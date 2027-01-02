import type { Buyer, PaymentInput, ReceiptDocument, SaleLine } from '@mubinflow/contracts'
import { addDays, applyRate, daysBetween } from '@mubinflow/core'
import { sql } from 'kysely'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import { Ctx } from '../../../platform/context.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { getCompany, listBranches, ownerOf } from '../../identity/index.ts'
import { receiveFromCustomer } from '../../ledger/index.ts'
import {
  feeProfile,
  issueCreditNote,
  issueInvoice,
  lastSales,
  receiptDocument,
  taxDocument,
} from '../../tax/index.ts'
import { type ChargeLine, chargeLines, PAYMENT_DAYS, pauseCredit, periodEnd } from '../domain/billing.ts'
import { changed, findSubscription, lockSubscription, resellerOf, today } from './subscriptions.ts'

const PLAN_NAMES: Record<string, { en: string; ar: string }> = {
  start: { en: 'Start plan', ar: 'باقة البداية' },
  restaurant: { en: 'Restaurant plan', ar: 'باقة المطعم' },
  complete: { en: 'Complete plan', ar: 'الباقة الكاملة' },
  nightlife: { en: 'Nightlife pack', ar: 'باقة السهرات' },
  delivery: { en: 'Delivery apps', ar: 'تطبيقات التوصيل' },
  hotel: { en: 'Hotel and beach pack', ar: 'باقة الفنادق والشواطئ' },
  catering: { en: 'Catering pack', ar: 'باقة التموين' },
  bakery: { en: 'Bakery pack', ar: 'باقة المخابز' },
  counter: { en: 'Café and canteen pack', ar: 'باقة المقاهي والمقاصف' },
  groups: { en: 'Groups and franchise pack', ar: 'باقة المجموعات والامتياز' },
}

const seller = (ctx: Ctx) => ctx.tx.selectFrom('operator.business').selectAll().executeTakeFirstOrThrow()

/**
 * Steps from the customer's records to the seller's, in the same transaction: the invoice and the note of the charge are
 * written together or not at all. Isolation applies on both sides.
 */
export async function asSeller<T>(
  ctx: Ctx,
  books: { sellerCompanyId: string; sellerBranchId: string },
  work: (seller: Ctx) => Promise<T>,
): Promise<T> {
  const narrow = (companyId: string) =>
    sql`select set_config('app.company_id', ${companyId}, true)`.execute(ctx.tx)
  await narrow(books.sellerCompanyId)
  const result = await work(
    new Ctx({
      tx: ctx.tx,
      companyId: books.sellerCompanyId,
      branchId: books.sellerBranchId,
      actor: SYSTEM_ACTOR,
      now: ctx.now,
      services: ctx.services,
    }),
  )
  await narrow(ctx.companyId)
  return result
}

/** Whose books this customer is invoiced from: its reseller's, or the seller's. null while they are not set up. */
export async function booksOf(ctx: Ctx) {
  const row = (await resellerOf(ctx)) ?? (await seller(ctx))
  const { sellerCompanyId, sellerBranchId } = row
  return sellerCompanyId && sellerBranchId && sellerCompanyId !== ctx.companyId
    ? { sellerCompanyId, sellerBranchId }
    : null
}

const saleLine = (ctx: Ctx, line: ChargeLine, discountFils: number, from: string, to: string): SaleLine => {
  const name = PLAN_NAMES[line.code] ?? { en: line.code, ar: line.code }
  return {
    lineId: ctx.newId(),
    menuItemId: null,
    name: `${name.en}, ${line.branch.name}, ${from} to ${to}`,
    nameAr: `${name.ar}، ${line.branch.nameAr ?? line.branch.name}، من ${from} إلى ${to}`,
    type: 'service',
    qty: 1_000,
    soldBy: 'portion',
    unitPriceFils: line.fils,
    options: [],
    grossFils: line.fils,
    discountFils,
    amountFils: line.fils - discountFils,
    vatCategory: 'S',
    chargeable: false,
  }
}

/**
 * Writes the invoice for the next period of this company, when it is due. In advance, one period at a time. Returns the
 * invoice number, or null when nothing was due.
 */
export async function billIfDue(ctx: Ctx): Promise<string | null> {
  await lockSubscription(ctx)
  const subscription = await findSubscription(ctx)
  if (subscription?.status !== 'active' || !subscription.billedThrough) return null
  const now = today(ctx)
  const from = addDays(subscription.billedThrough, 1)
  if (from > now || (subscription.suspendFrom && subscription.suspendFrom <= from)) return null
  const closure = await ctx.tx.selectFrom('operator.closure').select('closeOn').executeTakeFirst()
  if (closure && closure.closeOn <= from) return null
  const settings = await seller(ctx)
  const own = await booksOf(ctx)
  if (!own) return null

  const to = periodEnd(from, subscription.period as 'month' | 'year')
  const company = await getCompany(ctx)
  const branches = await listBranches(ctx)
  // A branch that sold since the last invoice is charged, whatever it is marked as on the day of this one.
  const since = addDays(from, subscription.period === 'year' ? -366 : -31)
  const sold = new Set(
    (await lastSales(ctx)).filter((s) => s.at.slice(0, 10) >= since).map((s) => s.branchId),
  )
  const billed = branches.filter((b) => b.status !== 'closed' || sold.has(b.id))
  const lines = chargeLines(
    subscription.price as { code: string; fils: number }[],
    billed.map((b) => ({ id: b.id, name: b.name, nameAr: b.nameAr, venueTypes: b.venueTypes })),
  )
  // Paused days that have passed and were not yet given back.
  const pauses = await ctx.tx.selectFrom('operator.pause').selectAll().execute()
  const elapsed = pauses.map((p) => {
    const last = p.untilDate < now ? p.untilDate : addDays(now, -1)
    const days = last < p.fromDate ? 0 : daysBetween(p.fromDate, last) + 1
    return { id: p.id, days, fresh: Math.max(0, days - p.creditedDays) }
  })
  const pausedDays = elapsed.reduce((sum, p) => sum + p.fresh, 0)
  const periodDays = daysBetween(from, to) + 1
  const covered = async () => {
    for (const { id, days } of elapsed) {
      await ctx.tx.updateTable('operator.pause').set({ creditedDays: days }).where('id', '=', id).execute()
    }
    await ctx.tx
      .updateTable('operator.subscription')
      .set({ billedThrough: to, adjustFils: 0 })
      .where('id', '=', subscription.id)
      .execute()
  }
  if (lines.length === 0) {
    await covered()
    return null
  }
  const owner = await ownerOf(ctx)
  const home = branches[0]
  const buyer: Buyer = {
    name: company.legalName,
    nameAr: company.legalNameAr,
    trn: company.trn,
    // A registered buyer's invoice needs an address.
    address: home?.address ?? (home ? `${home.name}, ${home.emirate}` : company.legalName),
    emirate: home?.emirate,
    email: owner?.email ?? null,
  }

  const invoice = await asSeller(ctx, own, async (books) => {
    const profile = await feeProfile(books, { channel: 'web' })
    // Prices of the plans are before VAT, and the guest rules of fees do not apply between businesses.
    const fees = { ...profile, serviceChargeBp: 0, municipalityFeeBp: 0, priceBasis: 'exclusive' as const }
    let owed = subscription.adjustFils
    const saleLines = lines.map((line) => {
      let off = pauseCredit(line.fils, pausedDays, periodDays, settings.pausePercent)
      // A change of plan is per branch. A credit comes off as far as the lines can take it.
      let on = 0
      if (subscription.adjustFils > 0 && line.code === subscription.plan) on = subscription.adjustFils
      else if (owed < 0) {
        const more = Math.min(-owed, line.fils - off)
        off += more
        owed += more
      }
      return saleLine(books, { ...line, fils: line.fils + on }, off, from, to)
    })
    const { totals } = taxDocument(saleLines, fees)
    return issueInvoice(books, {
      checkId: null,
      orderId: null,
      orderNumber: null,
      channel: 'web',
      guestId: null,
      staffId: null,
      tableName: null,
      covers: null,
      buyer,
      feeProfile: fees,
      lines: saleLines,
      payments: [
        { paymentId: books.newId(), method: 'house_account', amountFils: totals.totalFils, tipFils: 0 },
      ],
    })
  })

  const dueOn = addDays(now, PAYMENT_DAYS)
  const resold = await resellerOf(ctx)
  await ctx.tx
    .insertInto('operator.charge')
    .values({
      resellerId: resold?.id ?? null,
      resellerShareFils: resold?.sharePercent
        ? applyRate(invoice.totals.netFils, resold.sharePercent * 100)
        : 0,
      id: ctx.newId(),
      companyId: ctx.companyId,
      periodStart: from,
      periodEnd: to,
      issuedOn: now,
      dueOn,
      netFils: invoice.totals.netFils,
      vatFils: invoice.totals.vatFils,
      totalFils: invoice.totals.totalFils,
      invoiceId: invoice.id,
      invoiceNumber: invoice.number,
    })
    .execute()
  await covered()
  await ctx.audit('operator.invoiced', {
    details: { number: invoice.number, totalFils: invoice.totals.totalFils },
  })
  await ctx.notify({
    kind: 'operator.invoice',
    params: { number: invoice.number, date: dueOn },
    link: '/settings/subscription',
    permission: 'operator.manage_subscription',
  })
  await changed(ctx)
  return invoice.number
}

async function openCharge(ctx: Ctx, id: string) {
  const charge = await ctx.tx
    .selectFrom('operator.charge')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (!charge) throw notFound('Invoice')
  if (charge.cancelledAt) throw conflict('charge_cancelled', 'This invoice was taken back')
  if (charge.paidOn) throw conflict('charge_paid', 'This invoice is already paid')
  return charge
}

/** The customer paid. The seller's books move the amount from what is owed into the bank. */
export async function recordPayment(ctx: Ctx, id: string, input: PaymentInput) {
  const charge = await openCharge(ctx, id)
  const own = await booksOf(ctx)
  if (!own) throw conflict('no_seller', 'Set up your own business first')
  const company = await getCompany(ctx)
  await ctx.tx
    .updateTable('operator.charge')
    .set({ paidOn: input.paidOn, paidMethod: input.method, paidReference: input.reference ?? null })
    .where('id', '=', id)
    .execute()
  await asSeller(ctx, own, (books) =>
    receiveFromCustomer(books, {
      sourceKey: charge.id,
      date: input.paidOn,
      amountFils: charge.totalFils,
      into: input.method === 'cash' ? 'cash' : 'bank',
      party: company.legalName,
      branchId: own.sellerBranchId,
    }),
  )
  await ctx.audit('operator.payment_recorded', { details: { number: charge.invoiceNumber, ...input } })
  await changed(ctx)
}

/** An invoice written by mistake is never deleted: a credit note takes it back. */
export async function cancelCharge(ctx: Ctx, id: string, reason: string) {
  const charge = await openCharge(ctx, id)
  const own = await booksOf(ctx)
  if (!own) throw conflict('no_seller', 'Set up your own business first')
  const company = await getCompany(ctx)
  const note = await asSeller(ctx, own, async (books) => {
    const note = await issueCreditNote(books, { invoiceId: charge.invoiceId, reason })
    await receiveFromCustomer(books, {
      sourceKey: charge.id,
      date: note.businessDay,
      amountFils: note.totals.totalFils,
      into: 'credit_note',
      party: company.legalName,
      branchId: own.sellerBranchId,
    })
    return note
  })
  await ctx.tx
    .updateTable('operator.charge')
    .set({ cancelledAt: ctx.now.toISOString(), cancelReason: reason, creditNoteNumber: note.number })
    .where('id', '=', id)
    .execute()
  await ctx.audit('operator.invoice_cancelled', { details: { number: charge.invoiceNumber, reason } })
  await changed(ctx)
}

/** The legal document of a charge, as the seller's books hold it. */
export async function chargeInvoice(ctx: Ctx, id: string): Promise<ReceiptDocument> {
  const charge = await ctx.tx
    .selectFrom('operator.charge')
    .select('invoiceId')
    .where('id', '=', id)
    .executeTakeFirst()
  const own = await booksOf(ctx)
  if (!charge || !own) throw notFound('Invoice')
  return asSeller(ctx, own, (books) => receiptDocument(books, charge.invoiceId))
}
