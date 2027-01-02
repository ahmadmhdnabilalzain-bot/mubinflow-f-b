import type { Buyer, PaymentInput, ReceiptDocument, SaleLine } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { sql } from 'kysely'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import { Ctx } from '../../../platform/context.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { getCompany, listBranches, ownerOf } from '../../identity/index.ts'
import { receiveFromCustomer } from '../../ledger/index.ts'
import { feeProfile, issueCreditNote, issueInvoice, receiptDocument, taxDocument } from '../../tax/index.ts'
import { type ChargeLine, chargeLines, PAYMENT_DAYS, periodEnd } from '../domain/billing.ts'
import { changed, findSubscription, lockSubscription, today } from './subscriptions.ts'

const PLAN_NAMES: Record<string, { en: string; ar: string }> = {
  start: { en: 'Start plan', ar: 'باقة البداية' },
  restaurant: { en: 'Restaurant plan', ar: 'باقة المطعم' },
  complete: { en: 'Complete plan', ar: 'الباقة الكاملة' },
  nightlife: { en: 'Nightlife pack', ar: 'باقة السهرات' },
  delivery: { en: 'Delivery apps', ar: 'تطبيقات التوصيل' },
}

const seller = (ctx: Ctx) => ctx.tx.selectFrom('operator.business').selectAll().executeTakeFirstOrThrow()

/**
 * Steps from the customer's records to the seller's, in the same transaction: the invoice and the note of the charge are
 * written together or not at all. Isolation applies on both sides.
 */
async function asSeller<T>(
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

function books(row: { sellerCompanyId: string | null; sellerBranchId: string | null }) {
  const { sellerCompanyId, sellerBranchId } = row
  return sellerCompanyId && sellerBranchId ? { sellerCompanyId, sellerBranchId } : null
}

const saleLine = (ctx: Ctx, line: ChargeLine, from: string, to: string): SaleLine => {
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
    discountFils: 0,
    amountFils: line.fils,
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
  const own = books(settings)
  if (!own || own.sellerCompanyId === ctx.companyId) return null

  const to = periodEnd(from, subscription.period as 'month' | 'year')
  const company = await getCompany(ctx)
  const branches = await listBranches(ctx)
  const companyPaused =
    !!subscription.pausedFrom &&
    !!subscription.pausedUntil &&
    from >= subscription.pausedFrom &&
    from <= subscription.pausedUntil
  const lines = chargeLines(
    subscription.price as { code: string; fils: number }[],
    branches
      .filter((b) => b.status !== 'closed')
      .map((b) => ({
        id: b.id,
        name: b.name,
        nameAr: b.nameAr,
        venueTypes: b.venueTypes,
        paused: companyPaused || b.status === 'paused',
      })),
    settings.pausePercent,
  )
  const covered = () =>
    ctx.tx
      .updateTable('operator.subscription')
      .set({ billedThrough: to })
      .where('id', '=', subscription.id)
      .execute()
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
    const saleLines = lines.map((line) => saleLine(books, line, from, to))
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
  await ctx.tx
    .insertInto('operator.charge')
    .values({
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
  const own = books(await seller(ctx))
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
  const own = books(await seller(ctx))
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
  const own = books(await seller(ctx))
  if (!charge || !own) throw notFound('Invoice')
  return asSeller(ctx, own, (books) => receiptDocument(books, charge.invoiceId))
}
