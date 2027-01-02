import type { EventPayload } from '@mubinflow/contracts'
import { applyRate, reverseCharged } from '@mubinflow/core'
import { vatRateOn } from '@mubinflow/uae-rules'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { entityAt } from '../../identity/index.ts'
import { stored } from './scope.ts'

interface Purchase {
  sourceType: 'bill' | 'supplier_credit' | 'expense' | 'settlement'
  sourceId: string
  number: string
  date: string
  party: string | null
  netFils: number
  vatFils: number
  recoverableVatFils: number
  supplierTrn?: string | null
  reverseCharge?: 'goods_import' | 'services' | null
  rcVatFils?: number
  rcRecoverableFils?: number
  lines?: { description: string; netFils: number; vatFils: number }[]
}

/** A handler may run twice: the source document is the key. */
const record = async (ctx: Ctx, { lines, ...purchase }: Purchase) => {
  const entity = await entityAt(ctx, ctx.branchId, purchase.date)
  // A credit keeps what the bill could claim; everything else needs the tax number of whoever bought.
  const claim = purchase.sourceType === 'supplier_credit' || entity.trn
  await ctx.tx
    .insertInto('tax.purchase')
    .values({
      // The same on any server that hears of this document.
      id: sql<string>`platform.stable_id(${ctx.companyId}::text, 'tax.purchase', ${purchase.sourceType}::text, ${purchase.sourceId}::text)`,
      companyId: ctx.companyId,
      branchId: ctx.branchId,
      legalEntityId: stored(ctx, entity),
      ...purchase,
      recoverableVatFils: claim ? purchase.recoverableVatFils : 0,
      lines: lines ? json(lines) : null,
    })
    .onConflict((c) => c.doNothing())
    .execute()
}

export async function purchaseFromBill(ctx: Ctx, bill: EventPayload<'purchasing.bill_posted'>) {
  const rc = bill.reverseCharge ? reverseCharged(bill.lines, vatRateOn(bill.date)) : null
  await record(ctx, {
    sourceType: 'bill',
    sourceId: bill.billId,
    number: bill.number,
    date: bill.date,
    party: bill.supplierName,
    supplierTrn: bill.supplierTrn ?? null,
    reverseCharge: bill.reverseCharge ?? null,
    rcVatFils: rc?.vatFils ?? 0,
    rcRecoverableFils: rc?.recoverableFils ?? 0,
    lines: bill.lines.map((l) => ({ description: l.description, netFils: l.netFils, vatFils: l.vatFils })),
    netFils: bill.netFils,
    vatFils: bill.vatFils,
    recoverableVatFils: bill.recoverableVatFils,
  })
}

export async function purchaseFromCredit(
  ctx: Ctx,
  credit: EventPayload<'purchasing.supplier_credit_posted'>,
) {
  const bill = credit.billId
    ? await ctx.tx
        .selectFrom('tax.purchase')
        .select([
          'number',
          'date',
          'party',
          'supplierTrn',
          'vatFils',
          'recoverableVatFils',
          'reverseCharge',
          'rcVatFils',
          'rcRecoverableFils',
        ])
        .where('sourceType', '=', 'bill')
        .where('sourceId', '=', credit.billId)
        .executeTakeFirst()
    : null
  // VAT that was never claimed is not given back.
  const claimable = bill && bill.recoverableVatFils === 0 ? 0 : (credit.recoverableVatFils ?? credit.vatFils)
  const rcVat = bill?.reverseCharge ? applyRate(credit.netFils, vatRateOn(bill.date)) : 0
  await record(ctx, {
    sourceType: 'supplier_credit',
    reverseCharge: bill?.reverseCharge ?? null,
    rcVatFils: -rcVat,
    rcRecoverableFils: bill?.rcVatFils ? -Math.round((rcVat * bill.rcRecoverableFils) / bill.rcVatFils) : 0,
    sourceId: credit.creditId,
    number: bill?.number ?? '',
    date: credit.date,
    party: bill?.party ?? null,
    supplierTrn: bill?.supplierTrn ?? null,
    netFils: -credit.netFils,
    vatFils: -credit.vatFils,
    recoverableVatFils: -claimable,
  })
}

export async function purchaseFromExpense(ctx: Ctx, expense: EventPayload<'ledger.expense_recorded'>) {
  await record(ctx, {
    sourceType: 'expense',
    sourceId: expense.sourceId,
    number: expense.description.slice(0, 80),
    date: expense.date,
    party: expense.supplierName,
    netFils: expense.netFils,
    vatFils: expense.vatFils,
    recoverableVatFils: expense.vatFils,
  })
  if (expense.paidInCashFils > 0) {
    await cashPaid(ctx, expense.sourceId, expense.sourceId, expense.date, expense.paidInCashFils)
  }
  if (expense.cancelsSourceId) await cashTakenBack(ctx, expense.cancelsSourceId, expense)
}

/** A cancelled cash expense no longer counts towards the 12-month total. */
async function cashTakenBack(ctx: Ctx, sourceId: string, cancel: { sourceId: string; date: string }) {
  const { fils } = await ctx.tx
    .selectFrom('tax.cashPayment')
    .select(sql<number>`coalesce(sum(amount_fils), 0)::bigint`.as('fils'))
    .where('sourceId', '=', sourceId)
    .where('paymentId', '<>', cancel.sourceId)
    .executeTakeFirstOrThrow()
  if (fils > 0) await cashPaid(ctx, sourceId, cancel.sourceId, cancel.date, -fils)
}

const cashPaid = (ctx: Ctx, sourceId: string, paymentId: string, date: string, amountFils: number) =>
  ctx.tx
    .insertInto('tax.cashPayment')
    .values({
      id: sql<string>`platform.stable_id(${ctx.companyId}::text, 'tax.cash_payment', ${paymentId}::text, ${sourceId}::text)`,
      companyId: ctx.companyId,
      sourceId,
      paymentId,
      date,
      amountFils,
    })
    .onConflict((c) => c.doNothing())
    .execute()

export async function noteCashPayment(ctx: Ctx, payment: EventPayload<'ledger.supplier_paid'>) {
  if (payment.method !== 'cash') return
  for (const bill of payment.bills) {
    await cashPaid(ctx, bill.billId, payment.paymentId, payment.date, bill.amountFils)
  }
}

/** Used equipment sold: no bill of a guest, but VAT collected all the same. */
export async function saleFromAsset(ctx: Ctx, sale: EventPayload<'ledger.asset_sold'>) {
  const entity = await entityAt(ctx, sale.branchId ?? ctx.branchId, sale.date)
  await ctx.tx
    .insertInto('tax.otherSale')
    .values({
      id: sql<string>`platform.stable_id(${ctx.companyId}::text, 'tax.other_sale', ${sale.assetId}::text)`,
      companyId: ctx.companyId,
      sourceId: sale.assetId,
      legalEntityId: stored(ctx, entity),
      number: sale.number,
      date: sale.date,
      party: sale.buyerName,
      partyTrn: sale.buyerTrn,
      emirate: sale.emirate,
      netFils: sale.netFils,
      vatFils: sale.vatFils,
    })
    .onConflict((c) => c.doNothing())
    .execute()
}

/** The VAT inside a rebate was claimed with the purchases it is for, so it is given back. */
export async function purchaseFromRebate(ctx: Ctx, rebate: EventPayload<'purchasing.rebate_received'>) {
  if (rebate.vatFils === 0) return
  // A business without a tax number never claimed it.
  const claimed = (await entityAt(ctx, ctx.branchId, rebate.date)).trn
  await record(ctx, {
    sourceType: 'supplier_credit',
    sourceId: rebate.receivedId,
    number: `Rebate ${rebate.date}`,
    date: rebate.date,
    party: rebate.supplierName,
    netFils: -rebate.netFils,
    vatFils: -rebate.vatFils,
    recoverableVatFils: claimed ? -rebate.vatFils : 0,
  })
}

/**
 * A payout arrives with the company's fee already taken out, VAT included. That VAT is claimed like any other
 * purchase. The fee's invoice must then not be entered again as a bill or an expense.
 */
export async function purchaseFromPayout(ctx: Ctx, payout: EventPayload<'payments.settled'>) {
  if (payout.feeVatFils === 0) return
  await record(ctx, {
    sourceType: 'settlement',
    sourceId: payout.settlementId,
    number: `${payout.provider} ${payout.date}`.slice(0, 80),
    date: payout.date,
    party: payout.provider,
    netFils: payout.feeFils,
    vatFils: payout.feeVatFils,
    recoverableVatFils: payout.feeVatFils,
  })
}
