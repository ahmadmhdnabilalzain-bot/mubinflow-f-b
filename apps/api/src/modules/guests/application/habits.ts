import { type CreditNoteDocument, type InvoiceDocument, RhythmSettings } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { RAMADAN_AND_EID } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { runsCompanyWork } from '../../../platform/responsibility.ts'
import { type CreditFact, habitsOf, type SaleFact, type SoldLine } from '../domain/habits.ts'
import { type Pause, rhythmOf, yearlyPauses } from '../domain/rhythm.ts'
import { stableId } from '../infrastructure/stable.ts'
import { earnTerms, settleInvoice } from './loyalty.ts'
import { isOwnStaff } from './own-staff.ts'
import { lockGuest, resolveGuest } from './profiles.ts'
import { settleReferral, settleReferralOfInvoice } from './referrals.ts'

export const DEFAULT_RHYTHM: RhythmSettings = {
  minVisits: 4,
  maxUsualGapDays: 60,
  factorPercent: 200,
  minExtraDays: 7,
  summerBreak: true,
  summerFrom: '07-01',
  summerTo: '08-31',
  ramadan: true,
}
const KEY = 'guests.rhythm'

export const rhythmSettings = (ctx: Ctx) => ctx.setting(KEY, RhythmSettings, DEFAULT_RHYTHM)

export async function saveRhythmSettings(ctx: Ctx, input: RhythmSettings): Promise<void> {
  await ctx.saveSetting(KEY, input, null)
  await ctx.audit('guests.rhythm_changed', { details: { ...input } })
  await ctx.live('guests', { branchId: null })
}

/** The periods that do not count as silence, between two days. */
export function pausesBetween(settings: RhythmSettings, from: string, to: string): Pause[] {
  return [
    ...(settings.summerBreak ? yearlyPauses(from, to, settings.summerFrom, settings.summerTo) : []),
    ...(settings.ramadan ? RAMADAN_AND_EID.map((r) => ({ from: r.validFrom, to: r.validTo })) : []),
  ]
}

export async function factsOf(ctx: Ctx, guestId: string) {
  const sales = await ctx.tx
    .selectFrom('guests.invoiceFact')
    .select([
      'invoiceId',
      'orderId',
      'soldAtBranchId as branchId',
      'businessDay',
      'issuedAt',
      'channel',
      'covers',
      'totalFils',
      'lines',
    ])
    .where('guestId', '=', guestId)
    .execute()
  const credits = sales.length
    ? await ctx.tx
        .selectFrom('guests.creditFact')
        .select(['invoiceId', 'totalFils', 'lines'])
        .where(
          'invoiceId',
          'in',
          sales.map((s) => s.invoiceId),
        )
        .execute()
    : []
  return { sales: sales as unknown as SaleFact[], credits: credits as unknown as CreditFact[] }
}

/**
 * Rebuilds a guest's habits from their invoices and notes a missing regular who came back.
 * The caller holds the guest's lock.
 */
export async function recalculate(ctx: Ctx, guestId: string): Promise<void> {
  // A venue only has the sales of its own branch. It shows what the cloud worked out from all of them.
  if (!(await runsCompanyWork(ctx))) return
  const { sales, credits } = await factsOf(ctx, guestId)
  const { favourites, visitDays, channels, regular: _regular, ...habit } = habitsOf(sales, credits)
  const settings = await rhythmSettings(ctx)
  const pauses = visitDays.length ? pausesBetween(settings, visitDays[0] ?? '', visitDays.at(-1) ?? '') : []
  const rhythm = rhythmOf(visitDays, settings, pauses)
  const values = {
    ...habit,
    computedAt: ctx.now.toISOString(),
    usualGapDays: rhythm?.usualDays ?? null,
    regular: rhythm !== null,
    visitDays,
    favourites: json(favourites),
    favouriteItemIds: [...favourites.food, ...favourites.drinks].flatMap((f) =>
      f.menuItemId ? [f.menuItemId] : [],
    ),
    channels: json(Object.fromEntries(channels.map((c) => [c.channel, c.times]))),
  }
  await ctx.tx
    .insertInto('guests.habit')
    .values({
      id: stableId('guests.habit', ctx.companyId, guestId),
      companyId: ctx.companyId,
      guestId,
      ...values,
    })
    .onConflict((c) => c.column('guestId').doUpdateSet(values))
    .execute()
  await noteReturns(ctx, guestId, visitDays)
  await ctx.live('guests', { id: guestId, branchId: null })
}

async function noteReturns(ctx: Ctx, guestId: string, visitDays: string[]): Promise<void> {
  const slips = await ctx.tx
    .selectFrom('guests.slip')
    .select(['id', 'lastVisit', 'detectedOn', 'action', 'returnedOn'])
    .where('guestId', '=', guestId)
    .execute()
  for (const slip of slips) {
    const back = visitDays.find((day) => day > slip.lastVisit) ?? null
    if (back === slip.returnedOn) continue
    // A visit from before the alarm that was only learnt of now: they were never missing.
    if (back !== null && back < slip.detectedOn && slip.action === null) {
      await ctx.tx.deleteFrom('guests.slip').where('id', '=', slip.id).execute()
    } else {
      await ctx.tx.updateTable('guests.slip').set({ returnedOn: back }).where('id', '=', slip.id).execute()
    }
  }
}

/** One lock per invoice, so the invoice and its credit note cannot pass each other unseen. */
export const lockInvoice = (ctx: Ctx, invoiceId: string) => ctx.lock(`guests.invoice:${invoiceId}`)

export async function recordInvoice(ctx: Ctx, invoice: InvoiceDocument): Promise<void> {
  if (!invoice.guestId) return
  const guest = await resolveGuest(ctx, invoice.guestId)
  if (!guest) return
  await lockInvoice(ctx, invoice.id)
  await lockGuest(ctx, guest.id)
  const before = await ctx.tx
    .selectFrom('guests.invoiceFact')
    .select('totalFils')
    .where('guestId', '=', guest.id)
    .where('businessDay', '>', addDays(localDate(ctx.now), -365))
    .execute()
  const lines: SoldLine[] = invoice.lines.map((line) => ({
    lineId: line.lineId,
    menuItemId: line.menuItemId,
    name: line.name,
    nameAr: line.nameAr,
    type: line.type,
    qty: line.qty,
    soldBy: line.soldBy,
    options: line.options.map((o) => ({ name: o.name, nameAr: o.nameAr })),
    amountFils: line.amountFils,
  }))
  const usual = await earnTerms(
    ctx,
    invoice.businessDay,
    before.reduce((s, f) => s + f.totalFils, 0),
  )
  // Somebody on the staff who is their own guest earns nothing on a bill that staff took.
  const own = invoice.staffId !== null && (await isOwnStaff(ctx, guest.id))
  const terms = own ? { ...usual, pointsPerAed: 0, cashbackBp: 0, cards: [] } : usual
  await ctx.tx
    .insertInto('guests.invoiceFact')
    .values({
      id: stableId('guests.invoice_fact', ctx.companyId, invoice.id),
      companyId: ctx.companyId,
      guestId: guest.id,
      soldAtBranchId: invoice.branchId,
      invoiceId: invoice.id,
      orderId: invoice.orderId,
      businessDay: invoice.businessDay,
      issuedAt: invoice.issuedAt,
      channel: invoice.channel,
      covers: invoice.covers,
      totalFils: invoice.totals.totalFils,
      lines: json(lines),
      terms: json(terms),
    })
    .onConflict((c) => c.doNothing())
    .execute()
  await settleInvoice(ctx, invoice.id)
  await settleReferral(ctx, guest.id)
  await recalculate(ctx, guest.id)
}

export async function recordCreditNote(ctx: Ctx, note: CreditNoteDocument): Promise<void> {
  await lockInvoice(ctx, note.invoiceId)
  await ctx.tx
    .insertInto('guests.creditFact')
    .values({
      id: stableId('guests.credit_fact', ctx.companyId, note.id),
      companyId: ctx.companyId,
      creditNoteId: note.id,
      invoiceId: note.invoiceId,
      totalFils: note.totals.totalFils,
      lines: json(note.lines.map((l) => ({ lineId: l.lineId, qty: l.qty }))),
    })
    .onConflict((c) => c.doNothing())
    .execute()
  const fact = await ctx.tx
    .selectFrom('guests.invoiceFact')
    .select('guestId')
    .where('invoiceId', '=', note.invoiceId)
    .executeTakeFirst()
  if (!fact) return
  await lockGuest(ctx, fact.guestId)
  await settleInvoice(ctx, note.invoiceId)
  await settleReferralOfInvoice(ctx, note.invoiceId)
  await recalculate(ctx, fact.guestId)
}

/** Rebuilds habits that are older than the newest invoice, for example after records arrived from a venue. */
export async function catchUpHabits(ctx: Ctx): Promise<void> {
  const stale = await ctx.tx
    .selectFrom('guests.invoiceFact as f')
    .leftJoin('guests.habit as h', 'h.guestId', 'f.guestId')
    .select('f.guestId')
    .distinct()
    .where('f.companyId', '=', ctx.companyId)
    .where((eb) => eb.or([eb('h.id', 'is', null), eb('f.updatedAt', '>', eb.ref('h.updatedAt'))]))
    .execute()
  for (const { guestId } of stale) {
    await lockGuest(ctx, guestId)
    await recalculate(ctx, guestId)
  }
}
