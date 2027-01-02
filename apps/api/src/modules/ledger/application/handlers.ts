import type { EventPayload } from '@mubinflow/contracts'
import { applyRate, localDate, reverseCharged } from '@mubinflow/core'
import { VAT_RATE_BP } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { itemIndex } from '../../catalog/index.ts'
import type { AccountKey } from '../domain/chart.ts'
import * as rules from '../domain/posting.ts'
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
  await postDraft(ctx, rules.settlementDraft({ ...settlement, feeFils, feeVatFils }, from))
}

export async function onBill(ctx: Ctx, bill: EventPayload<'purchasing.bill_posted'>) {
  const recoverableVatFils = await claimableVat(ctx, bill.recoverableVatFils)
  const rc = bill.reverseCharge ? reverseCharged(bill.lines, VAT_RATE_BP) : null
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
    .select(['rcVatFils', 'rcRecoverableFils'])
    .where('id', '=', credit.billId)
    .executeTakeFirst()
  if (!bill?.rcVatFils) return null
  const vatFils = applyRate(credit.netFils, VAT_RATE_BP)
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
export const onPayroll = (ctx: Ctx, p: EventPayload<'people.payroll_approved'>) =>
  post(ctx, rules.payrollDraft(p))
export const onPayrollPaid = (ctx: Ctx, p: EventPayload<'people.payroll_paid'>) =>
  post(ctx, rules.payrollPaidDraft(p))
export const onAdvance = (ctx: Ctx, p: EventPayload<'people.advance_paid'>) =>
  post(ctx, rules.advanceDraft(p))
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
