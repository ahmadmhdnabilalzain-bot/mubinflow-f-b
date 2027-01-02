import type { EventPayload } from '@mubinflow/contracts'
import { allocate, applyRate, localDate, reverseCharged } from '@mubinflow/core'
import { vatRateOn } from '@mubinflow/uae-rules'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { itemIndex } from '../../catalog/index.ts'
import type { AccountKey } from '../domain/chart.ts'
import * as rules from '../domain/posting.ts'
import { byCompany } from './entity-lines.ts'
import { noteInvoice, refundCharge } from './house-accounts.ts'
import { postDraft } from './journal.ts'
import { claimableVat } from './vat.ts'

/** Which brand sold a menu item, so that sales and food cost can be shown per brand. */
async function brands(ctx: Ctx, menuItemIds: (string | null)[]) {
  const wanted = menuItemIds.some(Boolean)
  const byItem = new Map(wanted ? (await itemIndex(ctx)).map((i) => [i.id, i.brandId]) : [])
  return (id: string | null) => (id ? (byItem.get(id) ?? null) : null)
}

export async function onInvoice(ctx: Ctx, invoice: EventPayload<'tax.invoice_issued'>) {
  const brandOf = await brands(
    ctx,
    invoice.lines.map((l) => l.menuItemId),
  )
  for (const draft of rules.invoiceDrafts(invoice, brandOf)) await postDraft(ctx, draft)
  await noteInvoice(ctx, invoice)
}

export async function onCreditNote(ctx: Ctx, note: EventPayload<'tax.credit_note_issued'>) {
  const brandOf = await brands(
    ctx,
    note.lines.map((l) => l.menuItemId),
  )
  await postDraft(ctx, rules.creditNoteDraft(note, brandOf))
}

export async function onBadDebt(ctx: Ctx, debt: EventPayload<'nightlife.debt_written_off'>) {
  await postDraft(ctx, rules.badDebtDraft(debt))
}

export async function onSaleCost(ctx: Ctx, cost: EventPayload<'stock.sale_costed'>) {
  const brandOf = await brands(
    ctx,
    cost.lines.map((l) => l.menuItemId),
  )
  await postDraft(ctx, rules.saleCostDraft(cost, brandOf))
}

const WAITING: readonly AccountKey[] = ['card_clearing', 'online_clearing', 'aggregator_receivable']

/**
 * One payout can hold the takings of two companies. Each line of it is shared between them as their payments are; the
 * payments not booked yet count as the business's own.
 */
async function sharedByCompanies(
  ctx: Ctx,
  lines: rules.Draft['lines'],
  paymentIds: readonly string[],
): Promise<rules.Draft['lines']> {
  if (paymentIds.length === 0) return lines
  const taken = await ctx.tx
    .selectFrom('ledger.entry as e')
    .innerJoin('ledger.line as l', 'l.entryId', 'e.id')
    .select(['l.forBranchId', 'e.date', 'l.debitFils'])
    .where('e.sourceType', '=', 'payment')
    .where('e.sourceKey', 'in', [...paymentIds])
    .where('l.debitFils', '>', 0)
    .execute()
  const shares = await byCompany(
    ctx,
    taken.map((p) => ({ branchId: p.forBranchId, date: p.date, fils: p.debitFils })),
  )
  if (shares.length < 2) return lines.map((l) => ({ ...l, entityId: shares[0]?.entityId }))
  const weights = shares.map((s) => s.fils)
  // The last line takes what rounding left, so that each company's part balances too.
  const parts = lines.map((l) => allocate(Math.abs(l.fils), weights).map((f) => (l.fils < 0 ? -f : f)))
  return shares.flatMap((share, i) => {
    const own = lines.map((l, n) => ({ ...l, fils: parts[n]?.[i] ?? 0, entityId: share.entityId }))
    const off = own.reduce((s, l) => s + l.fils, 0)
    const bank = own.find((l) => l.account === 'bank')
    if (bank) bank.fils -= off
    return own
  })
}

/** A payout clears the account its payments are waiting in. */
export async function onSettlement(ctx: Ctx, settlement: EventPayload<'payments.settled'>) {
  // The event says what kind of money it is: the payments themselves may not be booked yet.
  const named = settlement.method ? rules.METHOD_ACCOUNT[settlement.method] : undefined
  let from: AccountKey = named ?? 'card_clearing'
  if (!named && settlement.paymentIds.length) {
    const rows = await ctx.tx
      .selectFrom('ledger.entry as e')
      .innerJoin('ledger.line as l', 'l.entryId', 'e.id')
      .innerJoin('ledger.account as a', 'a.id', 'l.accountId')
      .select(['a.key', (eb) => eb.fn.sum<string>('l.debitFils').as('fils')])
      .where('e.sourceType', '=', 'payment')
      .where('e.sourceKey', 'in', settlement.paymentIds)
      .where('a.key', 'in', [...WAITING])
      .groupBy('a.key')
      .execute()
    const biggest = rows.sort((a, b) => Number(b.fils) - Number(a.fils))[0]
    if (biggest) from = biggest.key as AccountKey
  }
  const feeVatFils = await claimableVat(ctx, settlement.feeVatFils)
  const feeFils = settlement.feeFils + settlement.feeVatFils - feeVatFils
  const draft = rules.settlementDraft({ ...settlement, feeFils, feeVatFils }, from)
  await postDraft(ctx, { ...draft, lines: await sharedByCompanies(ctx, draft.lines, settlement.paymentIds) })
}

export async function onBill(ctx: Ctx, bill: EventPayload<'purchasing.bill_posted'>) {
  const recoverableVatFils = await claimableVat(ctx, bill.recoverableVatFils)
  const rc = bill.reverseCharge ? reverseCharged(bill.lines, vatRateOn(bill.date)) : null
  await postDraft(ctx, rules.billDraft({ ...bill, recoverableVatFils }, rc))
  await ctx.tx
    .insertInto('ledger.bill')
    .values({
      id: bill.billId,
      companyId: ctx.companyId,
      branchId: ctx.branchId,
      supplierId: bill.supplierId,
      supplierName: bill.supplierName,
      supplierNameAr: bill.supplierNameAr ?? null,
      number: bill.number,
      date: bill.date,
      dueDate: bill.dueDate,
      totalFils: bill.totalFils,
      rcVatFils: rc?.vatFils ?? 0,
      rcRecoverableFils: rc?.recoverableFils ?? 0,
    })
    .onConflict((c) => c.column('id').doNothing())
    .execute()
}

/** The share of a bill's self-declared VAT that a credit on it takes back. */
async function givenBack(ctx: Ctx, credit: EventPayload<'purchasing.supplier_credit_posted'>) {
  if (!credit.billId) return null
  const bill = await ctx.tx
    .selectFrom('ledger.bill')
    .select(['date', 'rcVatFils', 'rcRecoverableFils'])
    .where('id', '=', credit.billId)
    .executeTakeFirst()
  if (!bill?.rcVatFils) return null
  const vatFils = applyRate(credit.netFils, vatRateOn(bill.date))
  return { vatFils, recoverableFils: Math.round((vatFils * bill.rcRecoverableFils) / bill.rcVatFils) }
}

export async function onSupplierCredit(ctx: Ctx, credit: EventPayload<'purchasing.supplier_credit_posted'>) {
  const recoverableVatFils = await claimableVat(ctx, credit.recoverableVatFils ?? credit.vatFils)
  await postDraft(
    ctx,
    rules.supplierCreditDraft({ ...credit, recoverableVatFils }, await givenBack(ctx, credit)),
  )
  if (!credit.billId) return
  await ctx.tx
    .insertInto('ledger.settlement')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      billId: credit.billId,
      sourceId: credit.creditId,
      kind: 'credit',
      amountFils: credit.totalFils,
    })
    .onConflict((c) => c.columns(['companyId', 'sourceId', 'billId', 'kind']).doNothing())
    .execute()
}

export async function onRebate(ctx: Ctx, rebate: EventPayload<'purchasing.rebate_received'>) {
  await post(ctx, rules.rebateDraft(rebate, await claimableVat(ctx, rebate.vatFils)))
}

const post = (ctx: Ctx, draft: rules.Draft) => postDraft(ctx, draft).then(() => undefined)

export const onCaptured = (ctx: Ctx, p: EventPayload<'payments.captured'>) =>
  post(ctx, rules.paymentDraft({ ...p, date: p.businessDay }))
export async function onRefunded(ctx: Ctx, p: EventPayload<'payments.refunded'>) {
  await post(ctx, rules.refundDraft(p))
  await refundCharge(ctx, p)
}
export const onChargeback = (ctx: Ctx, p: EventPayload<'payments.chargeback'>) => {
  const draft = rules.chargebackDraft(p)
  return draft.lines.length ? post(ctx, draft) : Promise.resolve()
}
export const onCashMoved = (ctx: Ctx, p: EventPayload<'payments.cash_moved'>) =>
  post(ctx, rules.cashMovedDraft(p))
export const onShiftClosed = (ctx: Ctx, p: EventPayload<'payments.shift_closed'>) =>
  post(ctx, rules.shiftDraft(p))
export const onStockValue = (ctx: Ctx, p: EventPayload<'stock.value_changed'>) =>
  post(ctx, rules.stockValueDraft(p))
export async function onReturnable(ctx: Ctx, p: EventPayload<'purchasing.returnable_moved'>) {
  await post(ctx, rules.returnableDraft(p))
  if (p.how !== 'bill' || !p.billId) return
  // The bill has this much less to pay.
  await ctx.tx
    .insertInto('ledger.settlement')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      billId: p.billId,
      sourceId: p.moveId,
      kind: 'credit',
      amountFils: p.fils,
    })
    .onConflict((c) => c.columns(['companyId', 'sourceId', 'billId', 'kind']).doNothing())
    .execute()
}
export const onGoods = (ctx: Ctx, p: EventPayload<'purchasing.goods_received'>) =>
  post(ctx, rules.goodsReceivedDraft(p))
export async function onPayroll(ctx: Ctx, p: EventPayload<'people.payroll_approved'>) {
  const advances = await ctx.tx
    .selectFrom('ledger.line as l')
    .innerJoin('ledger.account as a', 'a.id', 'l.accountId')
    .select(['l.forBranchId', (eb) => eb.fn.sum<string>(sql`l.debit_fils - l.credit_fils`).as('fils')])
    .where('a.key', '=', 'staff_advances')
    .groupBy('l.forBranchId')
    .execute()
  const lent = p.byBranch.map((b) => Number(advances.find((a) => a.forBranchId === b.branchId)?.fils ?? 0))
  await post(ctx, rules.payrollDraft(p, lent))
}
/** The wages leave the bank for the branches the payroll booked them to, so each company pays its own. */
export async function onPayrollPaid(ctx: Ctx, p: EventPayload<'people.payroll_paid'>) {
  const draft = rules.payrollPaidDraft(p)
  const owed = await ctx.tx
    .selectFrom('ledger.entry as e')
    .innerJoin('ledger.line as l', 'l.entryId', 'e.id')
    .innerJoin('ledger.account as a', 'a.id', 'l.accountId')
    .select(['l.forBranchId', (eb) => eb.fn.sum<string>('l.creditFils').as('fils')])
    .where('e.sourceType', '=', 'payroll')
    .where('e.sourceKey', '=', p.payrollId)
    .where('a.key', '=', 'wages_payable')
    .groupBy('l.forBranchId')
    .orderBy('l.forBranchId')
    .execute()
  if (owed.length === 0) return post(ctx, draft)
  const parts = allocate(
    p.netFils,
    owed.map((o) => Number(o.fils)),
  )
  await post(ctx, {
    ...draft,
    lines: draft.lines.flatMap((line) =>
      owed.map((o, i) => ({
        ...line,
        fils: (line.fils < 0 ? -1 : 1) * (parts[i] ?? 0),
        branchId: o.forBranchId,
      })),
    ),
  })
}
export const onAdvance = (ctx: Ctx, p: EventPayload<'people.advance_paid'>) =>
  post(ctx, rules.advanceDraft(p))
export const onFinePaid = (ctx: Ctx, p: EventPayload<'compliance.fine_paid'>) => post(ctx, rules.fineDraft(p))
export const onOpeningCredit = async (
  ctx: Ctx,
  p: EventPayload<'guests.credit_changed'>,
  event: { id: string; occurredAt: string },
) => {
  // Every other change of stored value is booked with the money that moved it.
  if (p.opening) await post(ctx, rules.openingCreditDraft(p, event.id, localDate(new Date(event.occurredAt))))
}
export const onCreditChange = async (
  ctx: Ctx,
  p: EventPayload<'guests.credit_changed'>,
  event: { id: string; occurredAt: string },
) => {
  const draft = rules.creditChangeDraft(p, event.id, localDate(new Date(event.occurredAt)))
  if (draft) await post(ctx, draft)
}
export const onPoints = (
  ctx: Ctx,
  p: EventPayload<'guests.points_changed'>,
  event: { id: string; occurredAt: string },
) => post(ctx, rules.pointsDraft(p, event.id, localDate(new Date(event.occurredAt))))
