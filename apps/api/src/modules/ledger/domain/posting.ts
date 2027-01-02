import type {
  CreditNoteDocument,
  EventPayload,
  ExpenseAccount,
  InvoiceDocument,
  InvoiceLine,
} from '@mubinflow/contracts'
import { allocate } from '@mubinflow/core'
import type { z } from 'zod'
import type { AccountKey } from './chart.ts'

/**
 * Posting rules: which accounts one business event debits and credits. This file and its table of examples
 * (posting.test.ts) are what an accountant reviews.
 */

export interface DraftLine {
  account: AccountKey
  /** Positive is a debit, negative a credit. */
  fils: number
  brandId?: string | null | undefined
  branchId?: string | null | undefined
  partyId?: string | null | undefined
}

export interface Draft {
  sourceType: string
  /** Together with sourceType: the same money or document is booked once. */
  sourceKey: string
  /** The day it counts on. */
  date: string
  memoKey: string
  memo: Record<string, string | number>
  lines: DraftLine[]
  spread?: { from: string; to: string } | undefined
}

const debit = (account: AccountKey, fils: number, about: Omit<DraftLine, 'account' | 'fils'> = {}) => ({
  account,
  fils,
  ...about,
})
const credit = (account: AccountKey, fils: number, about: Omit<DraftLine, 'account' | 'fils'> = {}) => ({
  account,
  fils: -fils,
  ...about,
})

/** Where money of one payment method lands. */
export const METHOD_ACCOUNT: Record<string, AccountKey> = {
  cash: 'cash_drawer',
  card: 'card_clearing',
  online: 'online_clearing',
  aggregator: 'aggregator_receivable',
  // Using a gift card, deposit or credit settles a debt to the guest.
  gift_card: 'gift_cards',
  pass: 'gift_cards',
  deposit: 'deposits',
  store_credit: 'store_credit',
  house_account: 'house_receivable',
  room_charge: 'house_receivable',
  staff_meal: 'staff_meals',
  owner: 'owner_drawings',
  bank_transfer: 'bank',
  other: 'cash_other',
}

/** What money is for. Anything but a bill is owed to the guest until used. */
const PURPOSE_ACCOUNT: Record<string, AccountKey> = {
  check: 'sales_clearing',
  deposit: 'deposits',
  gift_card: 'gift_cards',
  store_credit: 'store_credit',
  house_account: 'house_receivable',
}

const SALES_ACCOUNT: Record<InvoiceLine['type'], AccountKey> = {
  food: 'sales_food',
  drink: 'sales_drinks',
  alcohol: 'sales_alcohol',
  shisha: 'sales_shisha',
  retail: 'sales_other',
  service: 'sales_other',
}

type BrandOf = (menuItemId: string | null) => string | null

/** The sale itself, positive for an invoice and negative for a credit note. */
function saleLines(
  document: Pick<InvoiceDocument, 'lines' | 'totals'>,
  sign: 1 | -1,
  brandOf: BrandOf,
): DraftLine[] {
  const sales = new Map<string, DraftLine>()
  for (const line of document.lines) {
    const account = SALES_ACCOUNT[line.type]
    const brandId = brandOf(line.menuItemId)
    const key = `${account}:${brandId}`
    const sum = sales.get(key) ?? { account, fils: 0, brandId }
    sum.fils -= sign * line.netFils
    sales.set(key, sum)
  }
  const { totals } = document
  return [
    debit('sales_clearing', sign * totals.totalFils),
    ...sales.values(),
    credit('service_charge', sign * totals.serviceChargeFils),
    credit('fees_payable', sign * totals.municipalityFeeFils),
    credit('vat_output', sign * totals.vatFils),
    credit('cash_differences', sign * totals.roundingFils),
  ]
}

/** Money for a bill, a deposit or a card: into the account of its method, tips owed to staff. */
export function paymentDraft(payment: {
  paymentId: string
  purpose: string
  method: string
  amountFils: number
  tipFils: number
  date: string
  pass?: boolean | undefined
}): Draft {
  return {
    sourceType: 'payment',
    sourceKey: payment.paymentId,
    date: payment.date,
    memoKey: payment.purpose === 'check' ? 'payment' : `payment_${payment.pass ? 'pass' : payment.purpose}`,
    memo: {},
    lines: [
      debit(METHOD_ACCOUNT[payment.method] ?? 'cash_other', payment.amountFils + payment.tipFils),
      credit(PURPOSE_ACCOUNT[payment.purpose] ?? 'sales_clearing', payment.amountFils),
      credit('tips_payable', payment.tipFils),
    ],
  }
}

/**
 * An invoice books the sale, then each of its payments under the payment's own number. The payments module
 * announces the same money as payments.captured: whichever arrives first books it, the other changes nothing.
 */
export function invoiceDrafts(invoice: InvoiceDocument, brandOf: BrandOf): Draft[] {
  const sale: Draft = {
    sourceType: 'invoice',
    sourceKey: invoice.id,
    date: invoice.businessDay,
    memoKey: 'invoice',
    memo: { number: invoice.number },
    lines: saleLines(invoice, 1, brandOf),
  }
  // A replacement moves no money: each payment was booked when it was taken. Booked from here under the same id,
  // a payment partly given back since could be written down with what was left of it.
  const paid = invoice.replacesInvoiceId ? [] : invoice.payments
  return [sale, ...paid.map((p) => paymentDraft({ ...p, purpose: 'check', date: invoice.businessDay }))]
}

/** Reverses the sale. The money goes back when payments.refunded says so; until then it is owed to the guest. */
export function creditNoteDraft(note: CreditNoteDocument, brandOf: BrandOf): Draft {
  return {
    sourceType: 'credit_note',
    sourceKey: note.id,
    date: note.businessDay,
    memoKey: 'credit_note',
    memo: { number: note.number, invoice: note.invoiceNumber },
    lines: [
      ...saleLines(note, -1, brandOf),
      // An advance invoice taken back: the money it had used up is a deposit again.
      ...(note.advance
        ? [debit('sales_clearing', note.totals.totalFils), credit('deposits', note.totals.totalFils)]
        : []),
    ],
  }
}

export function refundDraft(refund: EventPayload<'payments.refunded'>): Draft {
  const paid = paymentDraft({ ...refund, date: refund.businessDay })
  return {
    ...paid,
    sourceType: 'refund',
    sourceKey: refund.refundId,
    memoKey: 'refund',
    lines: [
      ...paid.lines.map((l) => ({ ...l, fils: -l.fils })),
      // Handed over in coins: what the coin added or took off is rounding, as on a sale.
      ...(refund.roundingFils
        ? [
            credit(METHOD_ACCOUNT[refund.method] ?? 'cash_other', refund.roundingFils),
            debit('cash_differences', refund.roundingFils),
          ]
        : []),
    ],
  }
}

const CASH_COUNTER: Record<string, AccountKey> = {
  float: 'cash_safe',
  safe_drop: 'cash_safe',
  bank_deposit: 'bank',
  pay_in: 'cash_other',
  pay_out: 'cash_other',
}

/** An unpaid bill given up: it stops being owed and becomes a cost. Sales and VAT stay as invoiced. */
export function badDebtDraft(debt: EventPayload<'nightlife.debt_written_off'>): Draft {
  return {
    sourceType: 'bad_debt',
    sourceKey: debt.debtId,
    date: debt.businessDay,
    memoKey: 'bad_debt',
    memo: {},
    lines: [debit('bad_debts', debt.amountFils), credit('house_receivable', debt.amountFils)],
  }
}

/**
 * A container deposit is money the supplier holds. When the container goes back the supplier owes it; when it is
 * lost it is a cost; when they give it back it comes off what we owe them, or into the bank or the safe.
 */
export function returnableDraft(move: EventPayload<'purchasing.returnable_moved'>): Draft {
  const about = { partyId: move.supplierId }
  const back =
    move.how === 'bill'
      ? debit('payables', move.fils, about)
      : debit(move.how === 'cash' ? 'cash_safe' : 'bank', move.fils)
  const lines = {
    returned: [debit('returnable_claims', move.fils, about), credit('returnable_deposits', move.fils, about)],
    missing: [debit('containers_lost', move.fils, about), credit('returnable_deposits', move.fils, about)],
    settled: [back, credit('returnable_claims', move.fils, about)],
  }[move.type]
  return {
    sourceType: 'returnable',
    sourceKey: move.moveId,
    date: move.date,
    memoKey: `returnable_${move.type}`,
    memo: {},
    lines,
  }
}

export function cashMovedDraft(move: EventPayload<'payments.cash_moved'>): Draft {
  return {
    sourceType: 'cash_move',
    sourceKey: move.movementId,
    date: move.businessDay,
    memoKey: `cash_${move.kind}`,
    memo: {},
    lines: [
      debit('cash_drawer', move.amountFils),
      credit(CASH_COUNTER[move.kind] ?? 'cash_other', move.amountFils),
    ],
  }
}

export function shiftDraft(shift: EventPayload<'payments.shift_closed'>): Draft {
  const over = shift.countedCashFils - shift.expectedCashFils
  return {
    sourceType: 'shift',
    sourceKey: shift.shiftId,
    date: shift.businessDay,
    memoKey: over < 0 ? 'cash_short' : 'cash_over',
    memo: {},
    lines: [debit('cash_drawer', over), credit('cash_differences', over)],
  }
}

/**
 * A payout from a gateway, card machine or delivery app. from: which waiting account the paid payments sit in.
 * The fee of a delivery app is its commission.
 */
export function settlementDraft(settlement: EventPayload<'payments.settled'>, from: AccountKey): Draft {
  const { grossFils, feeFils, feeVatFils, netFils } = settlement
  return {
    sourceType: 'settlement',
    sourceKey: settlement.settlementId,
    date: settlement.date,
    memoKey: 'settlement',
    memo: { provider: settlement.provider },
    lines: [
      debit('bank', netFils),
      debit(from === 'aggregator_receivable' ? 'commission' : 'card_fees', feeFils),
      debit('vat_input', feeVatFils),
      credit(from, grossFils),
      // A payout that does not add up must still be visible.
      debit('cash_differences', grossFils - feeFils - feeVatFils - netFils),
    ],
  }
}

/**
 * A card company takes money back. While it is argued about it is money still owed to the business; the sale and its
 * VAT stand either way. The company's fee is not given back.
 */
export function chargebackDraft(c: EventPayload<'payments.chargeback'>): Draft {
  const lines =
    c.stage === 'taken'
      ? [
          debit('chargebacks_disputed', c.amountFils),
          debit('card_fees', c.feeFils),
          credit('bank', c.amountFils + c.feeFils),
        ]
      : c.stage === 'won'
        ? c.moneyTaken
          ? [debit('bank', c.amountFils), credit('chargebacks_disputed', c.amountFils)]
          : []
        : c.moneyTaken
          ? [debit('chargeback_losses', c.amountFils), credit('chargebacks_disputed', c.amountFils)]
          : [
              debit('chargeback_losses', c.amountFils),
              debit('card_fees', c.feeFils),
              credit('bank', c.amountFils + c.feeFils),
            ]
  return {
    sourceType: 'chargeback',
    sourceKey: `${c.chargebackId}:${c.stage}`,
    date: c.date,
    memoKey: `chargeback_${c.stage}`,
    memo: {},
    lines,
  }
}

export function saleCostDraft(cost: EventPayload<'stock.sale_costed'>, brandOf: BrandOf): Draft {
  const byBrand = new Map<string | null, number>()
  for (const line of cost.lines) {
    const brand = brandOf(line.menuItemId)
    byBrand.set(brand, (byBrand.get(brand) ?? 0) + line.costFils)
  }
  return {
    sourceType: 'sale_cost',
    // An order is costed each time more of it is sent.
    sourceKey: `${cost.orderId}:${cost.lines
      .map((l) => l.lineId)
      .sort()
      .join(',')}`,
    date: cost.businessDay,
    memoKey: 'sale_cost',
    memo: {},
    lines: [
      ...[...byBrand].map(([brandId, fils]) => debit('food_cost', fils, { brandId })),
      credit(
        'inventory',
        cost.lines.reduce((s, l) => s + l.costFils, 0),
      ),
    ],
  }
}

const STOCK_COUNTER: Record<EventPayload<'stock.value_changed'>['kind'], AccountKey> = {
  waste: 'waste',
  count: 'stock_differences',
  sale_reversed: 'food_cost',
  transfer_in: 'stock_transit',
  transfer_out: 'stock_transit',
  staff_meal: 'staff_meals',
  production: 'stock_differences',
  opening: 'opening',
}

export function stockValueDraft(change: EventPayload<'stock.value_changed'>): Draft {
  return {
    sourceType: 'stock_value',
    sourceKey: `${change.kind}:${change.sourceId}`,
    date: change.businessDay,
    memoKey: `stock_${change.kind}`,
    memo: {},
    lines: [
      debit('inventory', change.valueFils),
      credit(STOCK_COUNTER[change.kind], change.valueFils),
      ...(change.shortFils
        ? [debit('stock_differences', change.shortFils), credit('stock_transit', change.shortFils)]
        : []),
    ],
  }
}

/**
 * Goods come in at what was paid and leave at the price the owner costs dishes with. This sets the books to what the
 * shelves are worth, so that the gap between the two shows up in the food cost of the day and not years later.
 */
export function stockWorthDraft(gap: { branchId: string; day: string; fils: number }): Draft {
  return {
    sourceType: 'stock_worth',
    sourceKey: `${gap.branchId}:${gap.day}`,
    date: gap.day,
    memoKey: 'stock_worth',
    memo: {},
    lines: [debit('inventory', gap.fils), credit('stock_revaluation', gap.fils)],
  }
}

/** Goods left on consignment and used are owed for before their bill comes. The bill takes it back the same way. */
export function consignmentAccrualDraft(change: { branchId: string; day: string; fils: number }): Draft {
  return {
    sourceType: 'consignment_used',
    sourceKey: `${change.branchId}:${change.day}`,
    date: change.day,
    memoKey: 'consignment_used',
    memo: {},
    lines: [debit('inventory', change.fils), credit('consignment_used', change.fils)],
  }
}

export function goodsReceivedDraft(receipt: EventPayload<'purchasing.goods_received'>): Draft {
  const about = { partyId: receipt.supplierId }
  return {
    sourceType: 'goods_receipt',
    sourceKey: receipt.receiptId,
    date: receipt.receivedOn,
    memoKey: 'goods_received',
    memo: {},
    lines: [debit('inventory', receipt.valueFils), credit('grni', receipt.valueFils, about)],
  }
}

/** What a bill's line says the money was for. Goods belong to the value of the stock. */
const BILL_ACCOUNT: Record<z.infer<typeof ExpenseAccount>, AccountKey> = {
  stock: 'inventory',
  rent: 'rent',
  utilities: 'utilities',
  cleaning: 'cleaning',
  maintenance: 'repairs',
  equipment: 'equipment',
  marketing: 'marketing',
  licences: 'licences',
  delivery: 'transport',
  returnables: 'returnable_deposits',
  other: 'other_costs',
}
const billAccount = (name: string): AccountKey =>
  // Not something a bill is typed against: only a supplier's credit for a rebate says it.
  name === 'rebate' ? 'rebates' : ((BILL_ACCOUNT as Record<string, AccountKey>)[name] ?? 'other_costs')

/**
 * Goods were booked when they arrived, at the agreed price. Their bill clears exactly that, and what it asks more or
 * less, with the VAT that cannot be claimed, changes what the goods are worth.
 */
export function billDraft(
  bill: EventPayload<'purchasing.bill_posted'>,
  /** VAT declared by the business itself: owed to the tax office and, in part or whole, claimed back. */
  selfDeclared: { vatFils: number; recoverableFils: number } | null = null,
): Draft {
  const about = { partyId: bill.supplierId }
  const lines = bill.lines.flatMap((l) => {
    const costFils = l.costFils ?? l.netFils
    const arrivedFils = l.account === 'stock' ? (l.receivedFils ?? l.netFils) : 0
    return [debit('grni', arrivedFils, about), debit(billAccount(l.account), costFils - arrivedFils, about)]
  })
  const booked = lines.reduce((s, l) => s + l.fils, 0)
  const own = selfDeclared ?? { vatFils: 0, recoverableFils: 0 }
  return {
    sourceType: 'bill',
    sourceKey: bill.billId,
    date: bill.date,
    memoKey: 'bill',
    memo: { number: bill.number, supplier: bill.supplierName },
    lines: [
      ...lines,
      debit('vat_input', bill.recoverableVatFils + own.recoverableFils),
      credit('vat_output', own.vatFils),
      // Rounding on the supplier's paper. What of the self-declared VAT is not claimed is in the lines' cost.
      debit(
        'other_costs',
        bill.totalFils - booked - bill.recoverableVatFils + own.vatFils - own.recoverableFils,
      ),
      credit('payables', bill.totalFils, about),
    ],
  }
}

/** Goods that went back, or a lower price agreed later: both make the stock worth less. */
export function supplierCreditDraft(
  credit_: EventPayload<'purchasing.supplier_credit_posted'>,
  selfDeclared: { vatFils: number; recoverableFils: number } | null = null,
): Draft {
  const about = { partyId: credit_.supplierId }
  const claimedFils = credit_.recoverableVatFils ?? credit_.vatFils
  const lines = (credit_.lines ?? [{ account: 'stock', costFils: credit_.totalFils - claimedFils }]).map(
    (l) => credit(billAccount(l.account), l.costFils, about),
  )
  const booked = lines.reduce((s, l) => s - l.fils, 0)
  return {
    sourceType: 'supplier_credit',
    sourceKey: credit_.creditId,
    date: credit_.date,
    memoKey: 'supplier_credit',
    memo: {},
    lines: [
      debit('payables', credit_.totalFils, about),
      ...lines,
      credit('vat_input', claimedFils + (selfDeclared?.recoverableFils ?? 0)),
      debit('vat_output', selfDeclared?.vatFils ?? 0),
      credit(
        'other_costs',
        credit_.totalFils -
          booked -
          claimedFils +
          (selfDeclared?.vatFils ?? 0) -
          (selfDeclared?.recoverableFils ?? 0),
      ),
    ],
  }
}

/**
 * A rebate the supplier owed and has now given: off what is owed to them, or money in the bank. It lowers the cost of
 * what was sold; VAT the company cannot claim stays in that figure.
 */
export function rebateDraft(
  rebate: EventPayload<'purchasing.rebate_received'>,
  claimableVatFils: number,
): Draft {
  const about = { partyId: rebate.supplierId }
  const totalFils = rebate.netFils + rebate.vatFils
  return {
    sourceType: 'rebate',
    sourceKey: rebate.receivedId,
    date: rebate.date,
    memoKey: 'rebate',
    memo: { supplier: rebate.supplierName },
    lines: [
      rebate.how === 'money' ? debit('bank', totalFils) : debit('payables', totalFils, about),
      credit('rebates', totalFils - claimableVatFils),
      credit('vat_input', claimableVatFils),
    ],
  }
}

const monthRange = (month: string) => {
  const [y, m] = month.split('-').map(Number) as [number, number]
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
  return { from: `${month}-01`, to: last }
}

export function payrollDraft(
  payroll: EventPayload<'people.payroll_approved'>,
  /** What each branch of byBranch has lent its staff and not had back: repayments go where the money was lent. */
  lent: readonly number[] = [],
): Draft {
  const period = monthRange(payroll.month)
  const byBranch = payroll.byBranch.length
    ? payroll.byBranch
    : [{ branchId: null, grossFils: payroll.grossFils }]
  // Tips passed on are the guests' money, not a cost: they clear what is owed to staff. Each branch gets its share.
  const tips = payroll.tipsFils ?? 0
  const weights = byBranch.map((b) => b.grossFils)
  const tipsOf = allocate(tips, weights)
  // Deductions pay back advances, hand over the staff's pension share, or (fines, damage, meals, uniforms) leave
  // the company with less cost.
  const advances = payroll.advancesRepaidFils ?? payroll.deductionsFils
  const ownPension = payroll.employeePensionFils ?? 0
  const kept = payroll.deductionsFils - advances - ownPension
  const keptOf = allocate(kept, weights)
  // What is owed goes to each branch as its pay does, so that the books of the branch's company balance.
  const byWeight = (fils: number) =>
    allocate(Math.abs(fils), weights).map((part) => (fils < 0 ? -part : part))
  const shared = (account: AccountKey, parts: readonly number[]) =>
    parts.map((part, i) => debit(account, part, { branchId: byBranch[i]?.branchId ?? null }))
  const outside = byWeight(payroll.grossFils - weights.reduce((s, w) => s + w, 0))
  const repaid = lent.some((l) => l > 0)
    ? allocate(
        advances,
        lent.map((l) => Math.max(l, 0)),
      )
    : byWeight(advances)
  const own = byWeight(ownPension)
  const gratuity = byWeight(payroll.gratuityFils)
  const employer = byWeight(payroll.employerPensionFils)
  const staffOwed = weights.map(
    (gross, i) => gross + (outside[i] ?? 0) - (repaid[i] ?? 0) - (own[i] ?? 0) - (keptOf[i] ?? 0),
  )
  const minus = (parts: readonly number[]) => parts.map((p) => -p)
  return {
    sourceType: 'payroll',
    sourceKey: payroll.payrollId,
    date: period.to,
    memoKey: 'payroll',
    memo: { month: payroll.month },
    spread: period,
    lines: [
      ...byBranch.flatMap((b, i) => [
        debit('salaries', b.grossFils - (tipsOf[i] ?? 0) - (keptOf[i] ?? 0), { branchId: b.branchId }),
        debit('tips_payable', tipsOf[i] ?? 0, { branchId: b.branchId }),
      ]),
      ...shared('salaries', outside),
      // The change of the provision. Negative when a leaver was paid out: that payment is inside gross.
      ...shared('gratuity_cost', gratuity),
      ...shared('pension_cost', employer),
      ...shared('wages_payable', minus(staffOwed)),
      ...shared('staff_advances', minus(repaid)),
      ...shared('gratuity', minus(gratuity)),
      ...shared('pension', minus(employer.map((e, i) => e + (own[i] ?? 0)))),
    ],
  }
}

export function payrollPaidDraft(paid: EventPayload<'people.payroll_paid'>): Draft {
  return {
    sourceType: 'payroll_paid',
    sourceKey: paid.payrollId,
    date: paid.paidOn,
    memoKey: 'payroll_paid',
    memo: {},
    lines: [debit('wages_payable', paid.netFils), credit('bank', paid.netFils)],
  }
}

export function advanceDraft(advance: EventPayload<'people.advance_paid'>): Draft {
  return {
    sourceType: 'advance',
    sourceKey: advance.advanceId,
    date: advance.paidOn,
    memoKey: 'advance',
    memo: {},
    lines: [
      debit('staff_advances', advance.amountFils, { partyId: advance.staffId, branchId: advance.branchId }),
      credit('bank', advance.amountFils, { branchId: advance.branchId }),
    ],
  }
}

/** A fine paid from the fines book. It carries no VAT and is not deducted for corporate tax. */
export function fineDraft(fine: EventPayload<'compliance.fine_paid'>): Draft {
  return {
    sourceType: 'fine',
    sourceKey: fine.fineId,
    date: fine.paidOn,
    memoKey: 'fine',
    memo: { authority: fine.authority },
    lines: [
      debit('fines', fine.amountFils, { branchId: fine.branchId }),
      credit(fine.paidFrom, fine.amountFils, { branchId: fine.branchId }),
    ],
  }
}

/** Points earned are a promise with a value; points used or expired release it. */
export function pointsDraft(
  change: EventPayload<'guests.points_changed'>,
  eventId: string,
  date: string,
): Draft {
  const value = Math.sign(change.points) * Math.abs(change.valueFils)
  return {
    sourceType: 'points',
    sourceKey: eventId,
    date,
    memoKey: value > 0 ? 'points_earned' : 'points_used',
    memo: {},
    lines: [debit('loyalty_cost', value), credit('loyalty', value, { partyId: change.guestId })],
  }
}

/** Gift cards sold by the system used before: money already taken, still owed to whoever holds the card. */
export function openingCreditDraft(
  change: EventPayload<'guests.credit_changed'>,
  eventId: string,
  date: string,
): Draft {
  return {
    sourceType: 'opening_credit',
    sourceKey: eventId,
    date,
    memoKey: 'opening_credit',
    memo: {},
    lines: [
      debit('opening', change.valueFils),
      credit(change.kind === 'store_credit' ? 'store_credit' : 'gift_cards', change.valueFils),
    ],
  }
}

/**
 * Gift cards, passes and credit that change without money moving: given away, run out or corrected. Selling,
 * spending and refunding are booked with the money (see paymentDraft), so they give nothing here.
 */
export function creditChangeDraft(
  change: EventPayload<'guests.credit_changed'>,
  eventId: string,
  date: string,
): Draft | null {
  // Balances brought over from another system are booked as opening balances, not here.
  if (change.opening || change.valueFils === 0) return null
  const given = change.reason === 'issue' && change.given === true
  const writtenOff = change.reason === 'expire' || change.reason === 'adjust'
  if (!given && !writtenOff) return null
  const owed = change.kind === 'store_credit' ? 'store_credit' : 'gift_cards'
  return {
    sourceType: 'stored_value',
    sourceKey: eventId,
    date,
    memoKey: given ? 'credit_given' : 'credit_written_off',
    memo: {},
    lines: [debit(given ? 'given_away' : 'other_income', change.valueFils), credit(owed, change.valueFils)],
  }
}

/** Adds up lines of the same account and drops empty ones. */
export function tidy(lines: readonly DraftLine[]): DraftLine[] {
  const merged = new Map<string, DraftLine>()
  for (const line of lines) {
    const key = [line.account, line.brandId, line.branchId, line.partyId].join('|')
    const found = merged.get(key)
    if (found) found.fils += line.fils
    else merged.set(key, { ...line })
  }
  return [...merged.values()].filter((l) => l.fils !== 0)
}
