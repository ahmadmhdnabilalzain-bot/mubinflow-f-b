import type {
  Buyer,
  CateringDetail,
  CateringEvent,
  CateringEventInput,
  InvoiceDocument,
  PartPaymentInput,
  PlanItemInput,
  Quote,
  QuoteInput,
  QuoteLine,
  SaleLine,
} from '@mubinflow/contracts'
import { type Selectable, sql } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import type { DB } from '../../../platform/db-types.ts'
import { AppError, conflict, invalid, notFound } from '../../../platform/errors.ts'
import { getFloorPlan } from '../../floor/index.ts'
import { receivePayment } from '../../payments/index.ts'
import { feeProfile, issueInvoice } from '../../tax/index.ts'
import {
  depositDue,
  notYetInvoiced,
  partOf,
  type QuoteAmount,
  quoteTotal,
  standing,
} from '../domain/catering.ts'
import { canSend, markAccepted, sendsOf } from './quote-send.ts'
import { CATERING, requireVenue, tradingDay } from './venue.ts'

type EventRow = Selectable<DB['segments.event']>

const quoteView = (q: Selectable<DB['segments.quote']>): Quote => ({
  id: q.id,
  version: q.version,
  guests: q.guests,
  lines: q.lines as unknown as QuoteLine[],
  depositBp: q.depositBp,
  depositFils: depositDue(q.totalFils, q.depositBp),
  totalFils: q.totalFils,
  validUntil: q.validUntil,
  note: q.note,
  createdAt: q.createdAt,
  createdBy: q.createdBy,
})

async function views(ctx: Ctx, rows: readonly EventRow[]): Promise<CateringEvent[]> {
  if (rows.length === 0) return []
  const ids = rows.map((r) => r.id)
  const quotes = await ctx.tx
    .selectFrom('segments.quote')
    .select(['eventId', 'version', 'totalFils'])
    .where('eventId', 'in', ids)
    .orderBy('version')
    .execute()
  const invoices = await ctx.tx
    .selectFrom('segments.eventInvoice')
    .select(['eventId', 'totalFils', 'creditedFils', 'returnedFils'])
    .where('eventId', 'in', ids)
    .execute()
  return rows.map((row) => {
    const {
      companyId: _c,
      branchId: _b,
      createdAt: _at,
      goodsTakenAt: _g,
      goodsLineIds: _l,
      otherCostFils: _o,
      acceptedBy: _a,
      ...e
    } = row
    const own = quotes.filter((q) => q.eventId === e.id)
    const quote = own.find((q) => q.version === e.acceptedVersion) ?? own.at(-1)
    return {
      ...e,
      status: e.status as CateringEvent['status'],
      emirate: e.emirate as CateringEvent['emirate'],
      totalFils: quote?.totalFils ?? null,
      paidFils: invoices
        .filter((i) => i.eventId === e.id)
        .reduce((s, i) => s + i.totalFils - i.creditedFils, 0),
      writtenOffFils: invoices
        .filter((i) => i.eventId === e.id)
        .reduce((s, i) => s + Math.max(0, i.creditedFils - i.returnedFils), 0),
    }
  })
}

async function lockEvent(ctx: Ctx, id: string): Promise<EventRow> {
  const row = await ctx.tx
    .selectFrom('segments.event')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Event')
  return row
}

/**
 * Catering belongs to catering venues, private events to every venue. Each list and address sees only its own kind,
 * so that a plan with one does not open the other.
 */
export async function assertKind(ctx: Ctx, atVenue: boolean, eventId?: string): Promise<void> {
  if (!atVenue) await requireVenue(ctx, CATERING)
  if (!eventId) return
  const row = await ctx.tx
    .selectFrom('segments.event')
    .select('atVenue')
    .where('id', '=', eventId)
    .executeTakeFirst()
  if (row && row.atVenue !== atVenue) throw notFound('Event')
}

export async function listEvents(
  ctx: Ctx,
  which: 'open' | 'past',
  atVenue: boolean,
): Promise<CateringEvent[]> {
  const rows = await ctx.tx
    .selectFrom('segments.event')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('atVenue', '=', atVenue)
    .where('status', which === 'open' ? 'not in' : 'in', ['done', 'cancelled'])
    .orderBy('day', which === 'open' ? 'asc' : 'desc')
    .limit(200)
    .execute()
  return views(ctx, rows)
}

export async function eventDetail(ctx: Ctx, id: string): Promise<CateringDetail> {
  const row = await ctx.tx
    .selectFrom('segments.event')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!row) throw notFound('Event')
  const [view] = await views(ctx, [row])
  const quotes = await ctx.tx
    .selectFrom('segments.quote')
    .selectAll()
    .where('eventId', '=', id)
    .orderBy('version', 'desc')
    .execute()
  const plan = await ctx.tx
    .selectFrom('segments.eventItem')
    .select(['id', 'kind', 'name', 'nameAr', 'qty', 'supplier', 'done'])
    .where('eventId', '=', id)
    .orderBy('position')
    .orderBy('id')
    .execute()
  const invoices = await ctx.tx
    .selectFrom('segments.eventInvoice')
    .select(['id', 'kind', 'invoiceId', 'invoiceNumber', 'totalFils', 'creditedFils', 'method', 'at'])
    .where('eventId', '=', id)
    .orderBy('at')
    .execute()
  return {
    ...(view as CateringEvent),
    quotes: quotes.map(quoteView),
    plan: plan as CateringDetail['plan'],
    invoices: invoices as CateringDetail['invoices'],
    sends: await sendsOf(ctx, id),
    canSend: await canSend(ctx),
    acceptedBy: row.acceptedBy,
  }
}

/** One room is not given to two parties at once. Without times, an event holds the whole day. */
async function assertAreaFree(
  ctx: Ctx,
  id: string,
  wanted: { day: string; areaId: string; from: string; to: string },
): Promise<void> {
  await ctx.lock(`segments.area:${wanted.areaId}:${wanted.day}`)
  const { areas } = await getFloorPlan(ctx)
  if (!areas.some((a) => a.id === wanted.areaId)) throw notFound('Area')
  const others = await ctx.tx
    .selectFrom('segments.event')
    .select(['title', 'startTime', 'endTime'])
    .where('branchId', '=', ctx.branch)
    .where('areaId', '=', wanted.areaId)
    .where('day', '=', wanted.day)
    .where('id', '<>', id)
    .where('status', '<>', 'cancelled')
    .execute()
  const clash = others.find(
    (o) => (o.startTime ?? '00:00') < wanted.to && wanted.from < (o.endTime ?? '24:00'),
  )
  if (clash) throw conflict('area_taken', 'Another event has this room then', { title: clash.title })
}

export async function saveEvent(
  ctx: Ctx,
  id: string,
  input: z.output<typeof CateringEventInput>,
  atVenue: boolean,
) {
  await ctx.lock(`segments.event:${id}`)
  const before = await ctx.tx
    .selectFrom('segments.event')
    .select(['status', 'branchId'])
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (before && before.branchId !== ctx.branch) throw notFound('Event')
  if (before?.status === 'cancelled') throw conflict('event_cancelled', 'This event was called off')
  const values = {
    ...input,
    phone: input.phone || null,
    email: input.email || null,
    trn: input.trn || null,
    address: input.address || null,
    emirate: input.emirate || null,
    startTime: input.startTime || null,
    place: input.place || null,
    note: input.note || null,
    areaId: atVenue ? (input.areaId ?? null) : null,
    endTime: input.endTime || null,
  }
  if (values.areaId) {
    await assertAreaFree(ctx, id, {
      day: input.day,
      areaId: values.areaId,
      from: values.startTime ?? '00:00',
      to: values.endTime ?? '24:00',
    })
  }
  if (before) {
    await ctx.tx.updateTable('segments.event').set(values).where('id', '=', id).execute()
  } else {
    await ctx.tx
      .insertInto('segments.event')
      .values({
        ...values,
        atVenue,
        id,
        companyId: ctx.companyId,
        branchId: ctx.branch,
        number: await ctx.nextNumber('segments.catering'),
        createdAt: ctx.now.toISOString(),
      })
      .execute()
  }
  await ctx.audit('segments.event_saved', {
    entity: 'catering_event',
    entityId: id,
    details: { title: input.title, day: input.day, guests: input.guests },
  })
  await ctx.live('segments', { id })
  return eventDetail(ctx, id)
}

export async function addQuote(ctx: Ctx, eventId: string, input: z.output<typeof QuoteInput>) {
  const event = await lockEvent(ctx, eventId)
  const again = await ctx.tx
    .selectFrom('segments.quote')
    .select('id')
    .where('id', '=', input.id)
    .executeTakeFirst()
  if (again) return eventDetail(ctx, eventId)
  if (event.status !== 'inquiry' && event.status !== 'quoted') {
    throw conflict(
      'already_accepted',
      'The client accepted a quotation already. Start a new event for a new price',
    )
  }
  const lines = input.lines.map((l) => ({
    ...l,
    nameAr: l.nameAr || null,
    menuItemId: l.menuItemId ?? null,
    qty: l.kind === 'per_head' ? input.guests : l.qty,
  }))
  const total = quoteTotal(lines)
  if (total <= 0) throw invalid('empty_quote', 'The quotation adds up to nothing')
  const { max } = await ctx.tx
    .selectFrom('segments.quote')
    .select((eb) => eb.fn.max('version').as('max'))
    .where('eventId', '=', eventId)
    .executeTakeFirstOrThrow()
  const version = (max ?? 0) + 1
  await ctx.tx
    .insertInto('segments.quote')
    .values({
      id: input.id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      eventId,
      version,
      guests: input.guests,
      lines: json(lines),
      depositBp: input.depositBp,
      totalFils: total,
      validUntil: input.validUntil ?? null,
      note: input.note || null,
      createdAt: ctx.now.toISOString(),
      createdBy: ctx.actor.name,
    })
    .execute()
  await ctx.tx
    .updateTable('segments.event')
    .set({ status: 'quoted', guests: input.guests })
    .where('id', '=', eventId)
    .execute()
  await ctx.audit('segments.quote_made', {
    entity: 'catering_event',
    entityId: eventId,
    details: { version, totalFils: total },
  })
  await ctx.live('segments', { id: eventId })
  return eventDetail(ctx, eventId)
}

export async function acceptQuote(
  ctx: Ctx,
  eventId: string,
  input: { version: number; confirmExpired: boolean },
) {
  const event = await lockEvent(ctx, eventId)
  if (event.acceptedVersion === input.version) return eventDetail(ctx, eventId)
  if (event.status !== 'quoted') throw conflict('not_quoted', 'There is no open quotation to accept')
  const quote = await ctx.tx
    .selectFrom('segments.quote')
    .select(['guests', 'validUntil'])
    .where('eventId', '=', eventId)
    .where('version', '=', input.version)
    .executeTakeFirst()
  if (!quote) throw notFound('Quotation')
  if (quote.validUntil && quote.validUntil < (await tradingDay(ctx)) && !input.confirmExpired) {
    throw conflict('quote_expired', 'This quotation is no longer valid', { validUntil: quote.validUntil })
  }
  await markAccepted(
    ctx,
    eventId,
    { version: input.version, guests: quote.guests },
    { confirmExpired: input.confirmExpired },
  )
  return eventDetail(ctx, eventId)
}

export async function setEventStatus(ctx: Ctx, eventId: string, input: { status: 'done' | 'cancelled' }) {
  const event = await lockEvent(ctx, eventId)
  if (event.status === input.status) return eventDetail(ctx, eventId)
  if (event.status === 'done' || event.status === 'cancelled') {
    throw conflict('event_over', 'This event is closed')
  }
  const [view] = await views(ctx, [event])
  if (input.status === 'done' && event.status !== 'accepted') {
    throw conflict('not_accepted', 'Only an accepted event can take place')
  }
  // A done event keeps what is still owed on its page. A cancelled one gives the money back first, at the till.
  if (input.status === 'cancelled' && (view?.paidFils ?? 0) > 0) {
    throw conflict('refund_first', 'Money was taken for this event. Give it back before cancelling')
  }
  // Goods that went out are gone: such an event took place, it is not called off.
  if (input.status === 'cancelled' && event.goodsTakenAt) {
    throw conflict('goods_taken', 'The goods for this event have left stock')
  }
  await ctx.tx.updateTable('segments.event').set({ status: input.status }).where('id', '=', eventId).execute()
  await ctx.audit(`segments.event_${input.status}`, { entity: 'catering_event', entityId: eventId })
  await ctx.live('segments', { id: eventId })
  return eventDetail(ctx, eventId)
}

/**
 * Money received is a tax point: this issues the tax invoice for exactly that money, as its share of every quoted
 * line, and books it. Catering is invoiced at the quoted prices, which include VAT; no service charge is added.
 */
export async function takeEventPayment(ctx: Ctx, eventId: string, input: z.output<typeof PartPaymentInput>) {
  // A transfer is recorded by whoever reads the bank; cash and cards by whoever handles a till.
  if (input.method === 'bank_transfer') await ctx.allow('payments.on_account')
  else ctx.require('payments.take')
  return invoiceMoney(ctx, eventId, input)
}

/**
 * The client paid from their quotation: what is held is invoiced at once, like money taken at the till. Money for an
 * event that no longer wants it stays held, and the team is told.
 */
export async function onEventMoneyReceived(
  ctx: Ctx,
  payment: { purpose: string; paymentId: string; referenceId: string | null; amountFils: number },
): Promise<void> {
  if (payment.purpose !== 'deposit' || !payment.referenceId || !ctx.branchId) return
  const event = await ctx.tx
    .selectFrom('segments.event')
    .select(['id', 'status', 'number'])
    .where('id', '=', payment.referenceId)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!event) return
  // Worked out from the money itself, so that hearing of it twice books it once.
  const { rows } = await sql<{
    id: string
  }>`select platform.stable_id(${payment.paymentId}::text, 'event') as id`.execute(ctx.tx)
  const paymentId = (rows[0] as { id: string }).id
  const booked = await ctx.tx
    .selectFrom('segments.eventInvoice')
    .select('id')
    .where('id', '=', paymentId)
    .executeTakeFirst()
  if (booked) return
  await sql`savepoint event_money`.execute(ctx.tx)
  try {
    await invoiceMoney(ctx, event.id, {
      paymentId,
      method: 'deposit',
      amountFils: payment.amountFils,
      depositId: payment.paymentId,
    })
    await sql`release savepoint event_money`.execute(ctx.tx)
  } catch (error) {
    if (!(error instanceof AppError)) throw error
    await sql`rollback to savepoint event_money`.execute(ctx.tx)
  }
  await ctx.notify({
    kind: 'segments.event_paid_online',
    permission: 'segments.catering',
    params: { number: event.number },
    link: `/private-events/${event.id}`,
    dedupeKey: `segments.event_paid:${payment.paymentId}`,
  })
}

/** Issues the tax invoice for money received on an event, and writes the money against it. */
async function invoiceMoney(
  ctx: Ctx,
  eventId: string,
  input: {
    paymentId: string
    method: z.output<typeof PartPaymentInput>['method'] | 'deposit'
    amountFils: number
    /** Money already held, when it was paid online. */
    depositId?: string
  },
) {
  const event = await lockEvent(ctx, eventId)
  const before = await ctx.tx
    .selectFrom('segments.eventInvoice')
    .select('eventId')
    .where('id', '=', input.paymentId)
    .executeTakeFirst()
  if (before) {
    if (before.eventId !== eventId) throw conflict('payment_reused', 'This payment number was already used')
    return eventDetail(ctx, eventId)
  }
  if (event.status !== 'accepted' && event.status !== 'done') {
    throw conflict('not_accepted', 'Take money once the client accepted the quotation')
  }
  const quote = await ctx.tx
    .selectFrom('segments.quote')
    .selectAll()
    .where('eventId', '=', eventId)
    .where('version', '=', event.acceptedVersion as number)
    .executeTakeFirstOrThrow()
  const lines = quote.lines as unknown as QuoteLine[]
  const invoices = await ctx.tx
    .selectFrom('segments.eventInvoice')
    .select(['shares', 'totalFils', 'creditedFils', 'returnedFils'])
    .where('eventId', '=', eventId)
    .execute()
  // A credit note takes money off what the client owes. Only what was also given back is asked for again.
  const carried = invoices.map((i) =>
    standing(i.shares as unknown as QuoteAmount[], i.totalFils, Math.min(i.creditedFils, i.returnedFils)),
  )
  const remaining = notYetInvoiced(
    lines.map((l) => ({ lineId: l.id, fils: l.unitFils * l.qty })),
    carried,
  )
  const left = remaining.reduce((s, r) => s + r.fils, 0)
  if (input.amountFils > left) {
    throw conflict('overpayment', `Only ${left} fils are left on this event`, { openFils: left })
  }
  const shares = partOf(remaining, input.amountFils)
  const kind = input.amountFils === left ? 'final' : invoices.length === 0 ? 'deposit' : 'progress'
  const profile = await feeProfile(ctx, { channel: 'phone' })
  const names = {
    deposit: ['Deposit', 'عربون'],
    progress: ['Part payment', 'دفعة جزئية'],
    final: ['Balance', 'المبلغ المتبقي'],
  }
  const [en, ar] = names[kind] as [string, string]
  const saleLines: SaleLine[] = shares.map((s) => {
    const line = lines.find((l) => l.id === s.lineId) as QuoteLine
    return {
      lineId: ctx.newId(),
      menuItemId: line.menuItemId ?? null,
      name: `${en}: ${line.name} (event ${event.number})`,
      nameAr: `${ar}: ${line.nameAr || line.name} (مناسبة ${event.number})`,
      type: line.kind === 'per_head' ? 'food' : 'service',
      qty: 1000,
      soldBy: 'open',
      unitPriceFils: s.fils,
      options: [],
      grossFils: s.fils,
      discountFils: 0,
      amountFils: s.fils,
      vatCategory: 'S',
      chargeable: false,
    }
  })
  const buyer: Buyer | null = event.trn
    ? {
        name: event.clientName,
        trn: event.trn,
        address: event.address,
        email: event.email,
        emirate: event.emirate as Buyer['emirate'],
      }
    : null
  const invoice = await issueInvoice(ctx, {
    checkId: input.paymentId,
    orderId: null,
    orderNumber: null,
    channel: 'phone',
    guestId: null,
    staffId: ctx.actor.id,
    tableName: null,
    // The guests of an event count once, on its first invoice, however many parts it is paid in.
    covers: invoices.length === 0 ? quote.guests : null,
    buyer,
    feeProfile: { ...profile, serviceChargeBp: 0, municipalityFeeBp: 0, priceBasis: 'all_inclusive' },
    lines: saleLines,
    payments: [
      { paymentId: input.paymentId, method: input.method, amountFils: input.amountFils, tipFils: 0 },
    ],
  })
  await receivePayment(ctx, {
    paymentId: input.paymentId,
    method: input.method,
    amountFils: input.amountFils,
    detail: `Event ${event.number} · ${event.clientName}`,
    referenceId: input.paymentId,
    guestId: null,
    invoiceId: invoice.id,
    ...(input.depositId ? { depositId: input.depositId } : {}),
  })
  await ctx.tx
    .insertInto('segments.eventInvoice')
    .values({
      id: input.paymentId,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      eventId,
      kind,
      invoiceId: invoice.id,
      invoiceNumber: invoice.number,
      totalFils: invoice.totals.totalFils,
      method: input.method,
      shares: json(shares),
      at: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('segments.event_invoiced', {
    entity: 'catering_event',
    entityId: eventId,
    details: { number: invoice.number, kind, amountFils: input.amountFils },
  })
  await ctx.live('segments', { id: eventId })
  return eventDetail(ctx, eventId)
}

/** A buyer correction: the new invoice takes the place of the credited one. Nothing new was sold or paid. */
export async function onEventInvoiceReplaced(ctx: Ctx, invoice: InvoiceDocument) {
  if (!invoice.replacesInvoiceId) return
  const row = await ctx.tx
    .updateTable('segments.eventInvoice')
    // The credit note of the old one may have been counted just before.
    .set({ invoiceId: invoice.id, invoiceNumber: invoice.number, creditedFils: 0 })
    .where('invoiceId', '=', invoice.replacesInvoiceId)
    .returning('eventId')
    .executeTakeFirst()
  if (!row) return
  // The next part invoice goes to the corrected buyer too.
  if (invoice.buyer?.trn) {
    await ctx.tx
      .updateTable('segments.event')
      .set({
        trn: invoice.buyer.trn,
        address: invoice.buyer.address ?? null,
        emirate: invoice.buyer.emirate ?? null,
      })
      .where('id', '=', row.eventId)
      .execute()
  }
  await ctx.live('segments', { id: row.eventId })
}

/** The money of a part went back to the client. */
export async function onEventRefund(ctx: Ctx, refund: { paymentId: string; amountFils: number }) {
  await ctx.tx
    .updateTable('segments.eventInvoice')
    .set((eb) => ({ returnedFils: eb('returnedFils', '+', refund.amountFils) }))
    .where('id', '=', refund.paymentId)
    .execute()
}

export async function onEventCredit(ctx: Ctx, note: { invoiceId: string; totals: { totalFils: number } }) {
  await ctx.tx
    .updateTable('segments.eventInvoice')
    .set((eb) => ({ creditedFils: eb('creditedFils', '+', note.totals.totalFils) }))
    .where('invoiceId', '=', note.invoiceId)
    .execute()
}

export async function planFromQuote(ctx: Ctx, eventId: string) {
  const event = await lockEvent(ctx, eventId)
  const detail = await eventDetail(ctx, eventId)
  const quote = detail.quotes.find((q) => q.version === event.acceptedVersion) ?? detail.quotes[0]
  if (!quote) throw conflict('not_quoted', 'Make a quotation first')
  const have = new Set(detail.plan.map((p) => `${p.kind}:${p.name}`))
  let position = detail.plan.length
  const rows = quote.lines
    .filter((l) => l.kind !== 'fixed')
    .map((l) => ({
      kind: l.kind === 'hire' ? ('hire' as const) : ('pick' as const),
      name: l.name,
      nameAr: l.nameAr || null,
      qty: l.qty,
    }))
    .filter((r) => !have.has(`${r.kind}:${r.name}`))
    .map((r) => ({
      ...r,
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      eventId,
      position: position++,
    }))
  if (rows.length) await ctx.tx.insertInto('segments.eventItem').values(rows).execute()
  await ctx.live('segments', { id: eventId })
  return eventDetail(ctx, eventId)
}

export async function savePlanItem(
  ctx: Ctx,
  eventId: string,
  id: string,
  input: z.output<typeof PlanItemInput>,
) {
  await lockEvent(ctx, eventId)
  const values = { ...input, supplier: input.supplier || null }
  const { count } = await ctx.tx
    .selectFrom('segments.eventItem')
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .where('eventId', '=', eventId)
    .executeTakeFirstOrThrow()
  await ctx.tx
    .insertInto('segments.eventItem')
    .values({
      ...values,
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      eventId,
      position: Number(count),
    })
    .onConflict((c) => c.column('id').doUpdateSet(values).where('segments.eventItem.eventId', '=', eventId))
    .execute()
  await ctx.live('segments', { id: eventId })
  return { ok: true as const }
}

export async function removePlanItem(ctx: Ctx, eventId: string, id: string) {
  await lockEvent(ctx, eventId)
  await ctx.tx.deleteFrom('segments.eventItem').where('id', '=', id).where('eventId', '=', eventId).execute()
  await ctx.live('segments', { id: eventId })
  return { ok: true as const }
}
