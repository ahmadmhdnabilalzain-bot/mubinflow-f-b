import type { InvoiceDocument } from '@mubinflow/contracts'
import { describe, expect, it } from 'vitest'
import {
  advanceDraft,
  billDraft,
  cashMovedDraft,
  creditNoteDraft,
  type Draft,
  goodsReceivedDraft,
  invoiceDrafts,
  paymentDraft,
  payrollDraft,
  payrollPaidDraft,
  pointsDraft,
  refundDraft,
  saleCostDraft,
  settlementDraft,
  shiftDraft,
  stockValueDraft,
  stockWorthDraft,
  supplierCreditDraft,
  tidy,
} from './posting.ts'

/**
 * The accountant's table: for each business event, what is debited and what is credited.
 * Amounts in fils. Read "card_clearing 12600" as a debit and "-sales_food 10000" as a credit.
 */
const book = (draft: Draft) =>
  tidy(draft.lines).map((l) => `${l.fils < 0 ? '-' : ''}${l.account} ${Math.abs(l.fils)}`)

const noBrand = () => null
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const sale: InvoiceDocument = {
  id: id(1),
  number: 'B1-000001',
  kind: 'simplified',
  branchId: id(2),
  businessDay: '2027-01-01',
  issuedAt: '2027-01-01T08:00:00.000Z',
  checkId: null,
  orderId: null,
  orderNumber: null,
  channel: 'waiter',
  guestId: null,
  staffId: null,
  tableName: null,
  covers: null,
  buyer: null,
  feeProfile: {
    vatBp: 500,
    serviceChargeBp: 1000,
    municipalityFeeBp: 700,
    feeOnServiceCharge: false,
    vatOnFee: false,
    priceBasis: 'all_inclusive',
  },
  payments: [{ paymentId: id(3), method: 'card', amountFils: 12_249, tipFils: 500 }],
  lines: [
    {
      lineId: id(4),
      menuItemId: null,
      name: 'Dish',
      nameAr: null,
      type: 'food',
      qty: 1000,
      soldBy: 'portion',
      unitPriceFils: 12_249,
      options: [],
      grossFils: 12_249,
      discountFils: 0,
      amountFils: 12_249,
      vatCategory: 'S',
      chargeable: true,
      netFils: 10_000,
      vatFils: 500,
    },
  ],
  totals: {
    netFils: 10_000,
    discountFils: 0,
    serviceChargeFils: 1000,
    municipalityFeeFils: 700,
    vatFils: 550,
    roundingFils: -1,
    totalFils: 12_249,
  },
}

const payment = {
  paymentId: id(3),
  purpose: 'check' as const,
  referenceId: id(5),
  method: 'card' as const,
  amountFils: 12_249,
  tipFils: 500,
  guestId: null,
  staffId: null,
  shiftId: null,
  businessDay: '2027-01-01',
}

const EXAMPLES: [string, Draft, string[]][] = [
  [
    'a bill with service charge, fee, VAT and cash rounding',
    invoiceDrafts(sale, noBrand)[0] as Draft,
    [
      'sales_clearing 12249',
      '-sales_food 10000',
      '-service_charge 1000',
      '-fees_payable 700',
      '-vat_output 550',
      'cash_differences 1',
    ],
  ],
  [
    'its card payment with a tip, which belongs to staff',
    invoiceDrafts(sale, noBrand)[1] as Draft,
    ['card_clearing 12749', '-sales_clearing 12249', '-tips_payable 500'],
  ],
  [
    'a deposit taken for a booking is owed to the guest',
    paymentDraft({ ...payment, purpose: 'deposit', amountFils: 20_000, tipFils: 0, date: '2027-01-01' }),
    ['card_clearing 20000', '-deposits 20000'],
  ],
  [
    'a gift card sold',
    paymentDraft({ ...payment, purpose: 'gift_card', method: 'cash', tipFils: 0, date: '2027-01-01' }),
    ['cash_drawer 12249', '-gift_cards 12249'],
  ],
  [
    'a bill paid with that gift card',
    paymentDraft({ ...payment, method: 'gift_card', tipFils: 0, date: '2027-01-01' }),
    ['gift_cards 12249', '-sales_clearing 12249'],
  ],
  [
    'a delivery app order: the app owes the money',
    paymentDraft({ ...payment, method: 'aggregator', tipFils: 0, date: '2027-01-01' }),
    ['aggregator_receivable 12249', '-sales_clearing 12249'],
  ],
  [
    'the app pays out, keeping commission and its VAT',
    settlementDraft(
      {
        settlementId: id(6),
        provider: 'App',
        date: '2027-01-08',
        grossFils: 10_000,
        feeFils: 2_000,
        feeVatFils: 100,
        netFils: 7_900,
        paymentIds: [],
      },
      'aggregator_receivable',
    ),
    ['bank 7900', 'commission 2000', 'vat_input 100', '-aggregator_receivable 10000'],
  ],
  [
    'a full credit note',
    creditNoteDraft(
      {
        ...sale,
        id: id(7),
        number: 'B1-CN-000001',
        invoiceId: sale.id,
        invoiceNumber: sale.number,
        reason: 'x',
      },
      noBrand,
    ),
    [
      '-sales_clearing 12249',
      'sales_food 10000',
      'service_charge 1000',
      'fees_payable 700',
      'vat_output 550',
      '-cash_differences 1',
    ],
  ],
  [
    'the money going back to the card',
    refundDraft({ ...payment, refundId: id(8), reason: 'x' }),
    ['-card_clearing 12749', 'sales_clearing 12249', 'tips_payable 500'],
  ],
  [
    'cash taken from the till for a purchase',
    cashMovedDraft({
      movementId: id(9),
      shiftId: id(5),
      kind: 'pay_out',
      amountFils: -3_000,
      reason: 'ice',
      businessDay: '2027-01-01',
    }),
    ['-cash_drawer 3000', 'cash_other 3000'],
  ],
  [
    'a drawer counted short',
    shiftDraft({
      shiftId: id(5),
      staffId: id(2),
      deviceId: null,
      businessDay: '2027-01-01',
      expectedCashFils: 50_000,
      countedCashFils: 49_500,
    }),
    ['-cash_drawer 500', 'cash_differences 500'],
  ],
  [
    'ingredients used by a sale',
    saleCostDraft(
      {
        orderId: id(5),
        channel: 'waiter',
        businessDay: '2027-01-01',
        costFils: 3_100,
        lines: [{ lineId: id(4), menuItemId: null, costFils: 3_100, incomplete: false }],
      },
      noBrand,
    ),
    ['food_cost 3100', '-inventory 3100'],
  ],
  [
    'food thrown away',
    stockValueDraft({ sourceId: id(5), kind: 'waste', valueFils: -900, businessDay: '2027-01-01' }),
    ['-inventory 900', 'waste 900'],
  ],
  [
    'the shelves are worth less than the books say',
    stockWorthDraft({ branchId: id(1), day: '2027-01-01', fils: -700 }),
    ['-inventory 700', 'stock_revaluation 700'],
  ],
  [
    'goods arrive before the bill',
    goodsReceivedDraft({
      receiptId: id(5),
      supplierId: id(6),
      receivedOn: '2027-01-01',
      valueFils: 40_000,
      lines: [],
    }),
    ['inventory 40000', '-grni 40000'],
  ],
  [
    'the supplier bill for them, with a cleaning line and some VAT that cannot be claimed',
    billDraft({
      billId: id(7),
      supplierId: id(6),
      supplierName: 'Farm',
      number: '9',
      date: '2027-01-03',
      dueDate: '2027-02-02',
      lines: [
        { account: 'stock', description: 'veg', netFils: 40_000, vatFils: 2_000 },
        { account: 'cleaning', description: 'soap', netFils: 1_000, vatFils: 50, costFils: 1_050 },
      ],
      netFils: 41_000,
      vatFils: 2_050,
      totalFils: 43_050,
      recoverableVatFils: 2_000,
    }),
    ['grni 40000', 'cleaning 1050', 'vat_input 2000', '-payables 43050'],
  ],
  [
    'a bill that asks more than the goods were worth on arrival',
    billDraft({
      billId: id(7),
      supplierId: id(6),
      supplierName: 'Farm',
      number: '10',
      date: '2027-01-03',
      dueDate: '2027-02-02',
      lines: [
        { account: 'stock', description: 'veg', netFils: 42_000, vatFils: 2_100, receivedFils: 40_000 },
      ],
      netFils: 42_000,
      vatFils: 2_100,
      totalFils: 44_100,
      recoverableVatFils: 2_100,
    }),
    ['grni 40000', 'inventory 2000', 'vat_input 2100', '-payables 44100'],
  ],
  [
    'a bill of a repair shop with its delivery',
    billDraft({
      billId: id(7),
      supplierId: id(6),
      supplierName: 'Workshop',
      number: '11',
      date: '2027-01-03',
      dueDate: '2027-02-02',
      lines: [
        { account: 'maintenance', description: 'Oven door', netFils: 30_000, vatFils: 1_500 },
        { account: 'delivery', description: 'Van', netFils: 5_000, vatFils: 250 },
      ],
      netFils: 35_000,
      vatFils: 1_750,
      totalFils: 36_750,
      recoverableVatFils: 1_750,
    }),
    ['repairs 30000', 'transport 5000', 'vat_input 1750', '-payables 36750'],
  ],
  [
    'goods sent back to the supplier',
    supplierCreditDraft({
      creditId: id(8),
      billId: id(7),
      supplierId: id(6),
      date: '2027-01-04',
      netFils: 1_000,
      vatFils: 50,
      totalFils: 1_050,
    }),
    ['payables 1050', '-inventory 1000', '-vat_input 50'],
  ],
  [
    'a credit for goods, and for a cleaning bill whose VAT was never claimed',
    supplierCreditDraft({
      creditId: id(8),
      billId: id(7),
      supplierId: id(6),
      date: '2027-01-04',
      netFils: 2_000,
      vatFils: 100,
      totalFils: 2_100,
      recoverableVatFils: 50,
      lines: [
        { account: 'stock', costFils: 1_000 },
        { account: 'cleaning', costFils: 1_050 },
      ],
    }),
    ['payables 2100', '-inventory 1000', '-cleaning 1050', '-vat_input 50'],
  ],
  [
    'wages approved, with an advance taken back',
    payrollDraft({
      payrollId: id(9),
      month: '2027-01',
      grossFils: 900_000,
      deductionsFils: 50_000,
      netFils: 850_000,
      gratuityFils: 30_000,
      employerPensionFils: 10_000,
      byBranch: [],
      dueOn: '2027-02-01',
    }),
    [
      'salaries 900000',
      'gratuity_cost 30000',
      'pension_cost 10000',
      '-wages_payable 850000',
      '-staff_advances 50000',
      '-gratuity 30000',
      '-pension 10000',
    ],
  ],
  [
    'wages with tips passed on and a leaver whose end-of-service pay used more provision than was earned',
    payrollDraft({
      payrollId: id(9),
      month: '2027-01',
      grossFils: 1_000_000,
      deductionsFils: 0,
      netFils: 1_000_000,
      gratuityFils: -80_000,
      employerPensionFils: 0,
      byBranch: [],
      dueOn: '2027-02-01',
      tipsFils: 60_000,
    }),
    [
      'salaries 940000',
      'tips_payable 60000',
      '-gratuity_cost 80000',
      '-wages_payable 1000000',
      'gratuity 80000',
    ],
  ],
  [
    'wages paid',
    payrollPaidDraft({ payrollId: id(9), paidOn: '2027-02-01', netFils: 850_000 }),
    ['wages_payable 850000', '-bank 850000'],
  ],
  [
    'a salary advance',
    advanceDraft({ advanceId: id(5), staffId: id(6), amountFils: 50_000, paidOn: '2027-01-10' }),
    ['staff_advances 50000', '-bank 50000'],
  ],
  [
    'loyalty points earned',
    pointsDraft({ guestId: id(5), points: 10, valueFils: 100 }, id(6), '2027-01-01'),
    ['loyalty_cost 100', '-loyalty 100'],
  ],
]

describe('posting rules', () => {
  it.each(EXAMPLES)('%s', (_name, draft, expected) => {
    expect(book(draft)).toEqual(expected)
    expect(
      draft.lines.reduce((s, l) => s + l.fils, 0),
      'balances',
    ).toBe(0)
  })

  it('books the money of an invoice and of payments.captured under the same number', () => {
    const fromInvoice = invoiceDrafts(sale, noBrand)[1] as Draft
    const fromPayment = paymentDraft({ ...payment, date: payment.businessDay })
    expect([fromPayment.sourceType, fromPayment.sourceKey]).toEqual([
      fromInvoice.sourceType,
      fromInvoice.sourceKey,
    ])
    expect(book(fromPayment)).toEqual(book(fromInvoice))
  })
})

describe('rebates, free goods and consignment', () => {
  const bill = {
    billId: id(7),
    supplierId: id(6),
    supplierName: 'Farm',
    number: 'C-1',
    date: '2027-01-05',
    dueDate: '2027-02-05',
    netFils: 10_000,
    vatFils: 500,
    totalFils: 10_500,
    recoverableVatFils: 500,
  }

  it('takes a rebate on goods already used off the cost of sales, and the rest off the stock', () => {
    const draft = supplierCreditDraft({
      creditId: id(8),
      billId: null,
      supplierId: id(6),
      date: '2027-01-31',
      netFils: 10_000,
      vatFils: 500,
      totalFils: 10_500,
      recoverableVatFils: 500,
      lines: [
        { account: 'stock', costFils: 3_000 },
        { account: 'rebate', costFils: 7_000 },
      ],
    })
    expect(book(draft)).toEqual(
      expect.arrayContaining(['payables 10500', '-inventory 3000', '-rebates 7000', '-vat_input 500']),
    )
    expect(book(draft)).toHaveLength(4)
  })

  it('puts consigned goods into the stock only when they are billed, and free goods cost nothing', () => {
    const draft = billDraft({
      ...bill,
      lines: [
        {
          account: 'stock',
          description: 'Used',
          netFils: 10_000,
          vatFils: 500,
          costFils: 10_000,
          receivedFils: 0,
        },
        { account: 'stock', description: 'Free', netFils: 0, vatFils: 0, costFils: 0, receivedFils: 0 },
      ],
    })
    expect(book(draft)).toEqual(
      expect.arrayContaining(['inventory 10000', 'vat_input 500', '-payables 10500']),
    )
    expect(book(draft)).toHaveLength(3)
  })
})

describe('a replacement invoice', () => {
  it('books the sale and no money: each payment was booked when it was taken', () => {
    const drafts = invoiceDrafts({ ...sale, replacesInvoiceId: id(9) }, noBrand)
    expect(drafts.map((d) => d.sourceType)).toEqual(['invoice'])
  })
})
