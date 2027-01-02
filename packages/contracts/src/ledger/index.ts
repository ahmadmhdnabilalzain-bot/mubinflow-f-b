import { z } from 'zod'
import { StaffCostKind } from '../people/costs.ts'
import { endpoint } from '../shared/endpoint.ts'
import {
  counted,
  Fils,
  Id,
  IdParams,
  IsoDate,
  IsoDateTime,
  Name,
  Ok,
  Page,
  PositiveFils,
  paged,
  Shown,
} from '../shared/fields.ts'

/** Public contract of the ledger module: endpoints, schemas and types. */

export const ACCOUNT_TYPES = ['asset', 'liability', 'equity', 'income', 'expense'] as const
export const AccountType = z.enum(ACCOUNT_TYPES)
export type AccountType = z.infer<typeof AccountType>

/** How an owner reads the numbers. Balance sheet accounts have the group "balance". */
export const ACCOUNT_GROUPS = ['sales', 'food', 'staff', 'other', 'balance'] as const
export const AccountGroup = z.enum(ACCOUNT_GROUPS)
export type AccountGroup = z.infer<typeof AccountGroup>

export const Account = z.object({
  id: Id,
  code: z.string(),
  name: z.string(),
  nameAr: z.string(),
  type: AccountType,
  group: AccountGroup,
  /** Set for the accounts the system posts to by itself. */
  key: z.string().nullable(),
  /** Money you have: drawers, safe, petty cash and bank. */
  money: z.boolean(),
})
export type Account = z.infer<typeof Account>

export const JournalLine = z.object({
  accountId: Id,
  debitFils: PositiveFils,
  creditFils: PositiveFils,
})

export const EntryQuestion = z.object({
  id: Id,
  entryId: Id,
  entry: z.object({
    date: IsoDate,
    memoKey: z.string(),
    memo: z.record(z.string(), z.union([z.string(), z.number()])),
    note: z.string().nullable(),
    totalFils: z.int(),
  }),
  question: z.string(),
  askedBy: z.string().nullable(),
  askedAt: IsoDateTime,
  answers: z.array(z.object({ answer: z.string(), by: z.string().nullable(), at: IsoDateTime })),
})
export type EntryQuestion = z.infer<typeof EntryQuestion>

export const JournalEntry = z.object({
  id: Id,
  date: IsoDate,
  branchId: Id.nullable(),
  /** Text key under ledger "memo.". */
  memoKey: z.string(),
  memo: z.record(z.string(), z.union([z.string(), z.number()])),
  note: z.string().nullable(),
  sourceType: z.string(),
  reversesId: Id.nullable(),
  reversed: z.boolean(),
  /** A line of the bank statement is matched to it. */
  bankMatched: z.boolean(),
  lines: z.array(JournalLine.extend({ code: z.string(), name: z.string(), nameAr: z.string() })),
})
export type JournalEntry = z.infer<typeof JournalEntry>

export const Figures = z.object({
  salesFils: z.int(),
  foodFils: z.int(),
  /** Null when a brand is chosen: staff and other costs are not split by brand. */
  staffFils: z.int().nullable(),
  otherFils: z.int().nullable(),
  /** Cash short of what the drawers should hold; below zero, cash over. Not part of otherFils. */
  cashFils: z.int().nullable(),
  leftFils: z.int(),
  /** Wages of this period are not approved yet and were estimated from the last payroll. */
  staffEstimated: z.boolean(),
})
export type Figures = z.infer<typeof Figures>

export const PROFIT_PERIODS = ['today', 'week', 'month', 'last_month'] as const
export const ProfitNow = z.object({
  periods: z.array(
    z.object({
      period: z.enum(PROFIT_PERIODS),
      from: IsoDate,
      to: IsoDate,
      previousFrom: IsoDate,
      previousTo: IsoDate,
      current: Figures,
      previous: Figures,
    }),
  ),
})
export type ProfitNow = z.infer<typeof ProfitNow>

export const LedgerLine = z.object({
  entryId: Id,
  date: IsoDate,
  memoKey: z.string(),
  memo: z.record(z.string(), z.union([z.string(), z.number()])),
  note: z.string().nullable(),
  accountName: z.string(),
  accountNameAr: z.string(),
  /** Positive adds to the figure that was opened. */
  amountFils: z.int(),
})
export type LedgerLine = z.infer<typeof LedgerLine>

const StatementRow = z.object({
  accountId: Id,
  code: z.string(),
  name: z.string(),
  nameAr: z.string(),
  type: AccountType,
  group: AccountGroup,
  amountFils: z.int(),
})
export type StatementRow = z.infer<typeof StatementRow>

export const Statements = z.object({
  from: IsoDate,
  to: IsoDate,
  /** Income and expenses of the period, each as a positive number when normal. */
  profitAndLoss: z.array(StatementRow),
  profitFils: z.int(),
  /** Balances on the last day. */
  balanceSheet: z.array(StatementRow),
  /** Profit of all time up to the last day, which belongs to the owners. */
  earningsFils: z.int(),
  trialBalance: z.array(
    StatementRow.omit({ amountFils: true }).extend({ debitFils: z.int(), creditFils: z.int() }),
  ),
  cashFlow: z.object({
    openingFils: z.int(),
    closingFils: z.int(),
    rows: z.array(z.object({ sourceType: z.string(), amountFils: z.int() })),
  }),
})
export type Statements = z.infer<typeof Statements>

export const PAID_FROM = ['bank', 'petty_cash', 'cash_safe', 'cash_other', 'owner_capital'] as const
export const PaidFrom = z.enum(PAID_FROM)
export type PaidFrom = z.infer<typeof PaidFrom>

export const ExpenseInput = z
  .object({
    date: IsoDate,
    /** The expense account. */
    accountId: Id,
    /** What was paid, VAT included. */
    grossFils: z.int().positive(),
    /** VAT shown on a tax invoice from the supplier. Zero without one. */
    vatFils: PositiveFils.default(0),
    paidFrom: PaidFrom,
    supplierName: z.string().trim().max(200).nullish(),
    note: z.string().trim().max(500).nullish(),
    fileId: Id.nullish(),
    branchId: Id.nullable(),
  })
  .refine((e) => e.vatFils < e.grossFils, { path: ['vatFils'], message: 'VAT is more than the amount' })
export type ExpenseInput = z.infer<typeof ExpenseInput>

export const Expense = z.object({
  id: Id,
  date: IsoDate,
  accountId: Id,
  accountName: z.string(),
  accountNameAr: z.string(),
  grossFils: z.int(),
  vatFils: z.int(),
  paidFrom: PaidFrom,
  supplierName: z.string().nullable(),
  note: z.string().nullable(),
  fileId: Id.nullable(),
  branchId: Id.nullable(),
  cancelled: z.boolean(),
  /** A line of the bank statement is matched to it. */
  bankMatched: z.boolean(),
})
export type Expense = z.infer<typeof Expense>

export const ScheduledPayment = z.object({
  date: IsoDate,
  amountFils: z.int().positive(),
  /** Cheque number, when it is a cheque. */
  number: z.string().trim().max(40).nullish(),
})

export const RecurringInput = z.object({
  name: Name,
  accountId: Id,
  branchId: Id.nullable(),
  /** For the whole term, VAT included. */
  totalFils: z.int().positive(),
  vatFils: PositiveFils.default(0),
  startsOn: IsoDate,
  /** The cost is spread evenly over these months. */
  months: z.int().min(1).max(120),
  /** The whole amount left the bank today, such as a licence paid for the year. */
  paidNow: z.boolean().default(false),
  /** Cheques handed over or dates agreed. Empty: paid each month from the bank. */
  payments: z.array(ScheduledPayment).max(60).default([]),
  bankName: z.string().trim().max(80).nullish(),
})
export type RecurringInput = z.infer<typeof RecurringInput>

export const Recurring = z.object({
  id: Id,
  name: z.string(),
  accountName: z.string(),
  accountNameAr: z.string(),
  branchId: Id.nullable(),
  totalFils: z.int(),
  monthlyFils: z.int(),
  startsOn: IsoDate,
  endsOn: IsoDate,
  stopped: z.boolean(),
  nextPayment: z.object({ date: IsoDate, amountFils: z.int() }).nullable(),
  /** Not yet counted as a cost: the months still to come. */
  leftFils: z.int(),
})
export type Recurring = z.infer<typeof Recurring>

export const CHEQUE_STATES = ['pending', 'cleared', 'bounced', 'cancelled'] as const
export const Cheque = z.object({
  id: Id,
  direction: z.enum(['given', 'received']),
  number: z.string().nullable(),
  bankName: z.string().nullable(),
  date: IsoDate,
  amountFils: z.int(),
  party: z.string(),
  status: z.enum(CHEQUE_STATES),
  clearedOn: IsoDate.nullable(),
})
export type Cheque = z.infer<typeof Cheque>

export const ReceivedChequeInput = z.object({
  number: z.string().trim().min(1).max(40),
  bankName: z.string().trim().max(80).nullish(),
  date: IsoDate,
  amountFils: z.int().positive(),
  party: Name,
  branchId: Id.nullable(),
})

export const OpenBill = z.object({
  id: Id,
  supplierId: Id,
  supplierName: z.string(),
  supplierNameAr: z.string().nullable(),
  number: z.string(),
  date: IsoDate,
  dueDate: IsoDate,
  totalFils: z.int(),
  openFils: z.int(),
})
export type OpenBill = z.infer<typeof OpenBill>

export const SupplierPayInput = z.object({
  date: IsoDate,
  method: z.enum(['bank', 'cash', 'cheque']),
  /** Cheque number or transfer reference. */
  reference: z.string().trim().max(60).nullish(),
  /** Cheques only: the date written on it, when it can be cashed. */
  chequeDate: IsoDate.nullish(),
  bankName: z.string().trim().max(80).nullish(),
  bills: z
    .array(z.object({ billId: Id, amountFils: z.int().positive() }))
    .min(1)
    .max(100),
})
export type SupplierPayInput = z.infer<typeof SupplierPayInput>

export const SupplierPayment = z.object({
  id: Id,
  supplierName: z.string(),
  date: IsoDate,
  method: z.enum(['bank', 'cash', 'cheque']),
  reference: z.string().nullable(),
  chequeDate: IsoDate.nullable(),
  totalFils: z.int(),
  bills: z.array(z.object({ number: z.string(), date: IsoDate, amountFils: z.int() })),
})
export type SupplierPayment = z.infer<typeof SupplierPayment>

export const MoneyBalance = z.object({
  accountId: Id,
  key: z.string().nullable(),
  name: z.string(),
  nameAr: z.string(),
  balanceFils: z.int(),
})

export const BankRow = z.object({
  date: IsoDate,
  description: z.string().max(500),
  reference: z.string().max(100).nullish(),
  /** Money in is positive, money out negative. */
  amountFils: Fils,
})
export type BankRow = z.infer<typeof BankRow>

export const Suggestion = z.object({
  kind: z.enum(['entry', 'cheque']),
  id: Id,
  date: IsoDate,
  memoKey: z.string(),
  memo: z.record(z.string(), z.union([z.string(), z.number()])),
  amountFils: z.int(),
})
export type Suggestion = z.infer<typeof Suggestion>

export const BankLine = BankRow.extend({
  id: Id,
  reference: z.string().nullable(),
  matched: z.boolean(),
  suggestions: z.array(Suggestion),
  /** Money that came in and fits nothing in the books, while a card company or delivery app still owes money. */
  maybePayout: z.boolean(),
})
export type BankLine = z.infer<typeof BankLine>

export const Bank = z.object({
  lines: z.array(BankLine),
  totalLines: z.int(),
  /** What the books say is in the bank today. */
  booksFils: z.int(),
  /** In the books but not on any imported statement. */
  notOnStatementFils: z.int(),
  /** On the statement but not in the books. */
  /** In the books and on no statement line: what the figure above is made of. */
  notOnStatement: z.array(
    z.object({
      id: Id,
      date: IsoDate,
      memoKey: z.string(),
      memo: z.record(z.string(), z.union([z.string(), z.number()])),
      amountFils: z.int(),
    }),
  ),
  notInBooksFils: z.int(),
})
export type Bank = z.infer<typeof Bank>

export const ASSET_PAID_FROM = ['bank', 'petty_cash', 'cash_safe', 'owner_capital', 'owned_before'] as const

export const AssetInput = z
  .object({
    name: Name,
    branchId: Id,
    boughtOn: IsoDate,
    /** What was paid, VAT included. */
    grossFils: z.int().positive(),
    /** VAT shown on the supplier's tax invoice. Zero without one. */
    vatFils: PositiveFils.default(0),
    months: z.int().min(1).max(240),
    /** What it is expected to be worth at the end of that time. */
    residualFils: PositiveFils.default(0),
    /** owned_before: it was already there when the books started. */
    paidFrom: z.enum(ASSET_PAID_FROM),
    supplierName: z.string().trim().max(200).nullish(),
  })
  .refine((a) => a.vatFils < a.grossFils, { path: ['vatFils'], message: 'VAT is more than the amount' })
export type AssetInput = z.infer<typeof AssetInput>

export const Asset = z.object({
  id: Id,
  name: z.string(),
  branchId: Id,
  boughtOn: IsoDate,
  costFils: z.int(),
  monthlyFils: z.int(),
  /** What the books still count it as worth. */
  valueFils: z.int(),
  months: z.int(),
  status: z.enum(['in_use', 'sold', 'scrapped', 'returned']),
  disposedOn: IsoDate.nullable(),
  proceedsFils: z.int().nullable(),
  saleNumber: z.string().nullable(),
})
export type Asset = z.infer<typeof Asset>

export const DisposalInput = z.union([
  z.object({ kind: z.literal('scrap'), date: IsoDate }),
  z.object({
    kind: z.literal('sell'),
    date: IsoDate,
    /** What the buyer pays, VAT included. */
    priceFils: z.int().positive(),
    paidTo: z.enum(['bank', 'cash_safe', 'petty_cash']),
    buyerName: Name,
    buyerTrn: z
      .string()
      .regex(/^1\d{13}3$/, '15 digits, starting with 1 and ending with 3')
      .nullish(),
    buyerAddress: z.string().trim().max(300).nullish(),
  }),
])
export type DisposalInput = z.infer<typeof DisposalInput>

/** Everything on the tax invoice for a sold asset. */
export const AssetSale = z.object({
  number: z.string(),
  date: IsoDate,
  name: z.string(),
  netFils: z.int(),
  vatFils: z.int(),
  totalFils: z.int(),
  seller: z.object({
    legalName: z.string(),
    legalNameAr: z.string().nullable(),
    trn: z.string().nullable(),
    address: z.string().nullable(),
  }),
  buyer: z.object({ name: z.string(), trn: z.string().nullable(), address: z.string().nullable() }),
})
export type AssetSale = z.infer<typeof AssetSale>

export const HouseAccountInput = z.object({
  name: Name,
  nameAr: z.string().trim().max(200).nullish(),
  trn: z
    .string()
    .regex(/^1\d{13}3$/, '15 digits, starting with 1 and ending with 3')
    .nullish(),
  address: z.string().trim().max(300).nullish(),
  contactName: z.string().trim().max(120).nullish(),
  phone: z.string().trim().max(40).nullish(),
  email: z.email().nullish(),
  /** Null: no limit. */
  limitFils: PositiveFils.nullable(),
  termsDays: z.int().min(0).max(365).default(30),
  blocked: z.boolean().default(false),
})
export type HouseAccountInput = z.input<typeof HouseAccountInput>

export const AccountPersonInput = z.object({
  name: Name,
  /** The company's own name for the person, such as a staff number. */
  reference: z.string().trim().max(60).nullish(),
  /** For a calendar month. Null: no limit of their own. */
  monthlyLimitFils: PositiveFils.nullable(),
  active: z.boolean(),
})
export type AccountPersonInput = z.infer<typeof AccountPersonInput>

export const AccountPerson = z.object({
  id: Id,
  name: z.string(),
  reference: z.string().nullable(),
  monthlyLimitFils: z.int().nullable(),
  active: z.boolean(),
})
export type AccountPerson = z.infer<typeof AccountPerson>

export const AccountMonth = z.object({
  account: z.object({ name: z.string(), nameAr: z.string().nullable(), trn: z.string().nullable() }),
  month: z.string(),
  from: IsoDate,
  to: IsoDate,
  people: z.array(
    z.object({
      /** Null: signed before people were named. */
      name: z.string().nullable(),
      reference: z.string().nullable(),
      count: z.int(),
      amountFils: z.int(),
      limitFils: z.int().nullable(),
    }),
  ),
  lines: z.array(
    z.object({
      date: IsoDate,
      invoiceNumber: z.string().nullable(),
      number: z.string(),
      person: z.string().nullable(),
      amountFils: z.int(),
    }),
  ),
  totalFils: z.int(),
})
export type AccountMonth = z.infer<typeof AccountMonth>

export const Ages = z.object({
  notDueFils: z.int(),
  days30Fils: z.int(),
  days60Fils: z.int(),
  days90Fils: z.int(),
  olderFils: z.int(),
})

export const HouseAccount = z.object({
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  trn: z.string().nullable(),
  address: z.string().nullable(),
  contactName: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  limitFils: z.int().nullable(),
  termsDays: z.int(),
  blocked: z.boolean(),
  /** Negative when they paid more than they owe, after a refund. */
  owedFils: z.int(),
  overdueFils: z.int(),
  ages: Ages,
  remindedAt: IsoDateTime.nullable(),
})
export type HouseAccount = z.infer<typeof HouseAccount>

export const OpenItem = z.object({
  chargeId: Id,
  number: z.string(),
  invoiceNumber: z.string().nullable(),
  date: IsoDate,
  dueDate: IsoDate,
  amountFils: z.int(),
  openFils: z.int(),
})
export type OpenItem = z.infer<typeof OpenItem>

export const StatementLine = z.object({
  date: IsoDate,
  kind: z.enum(['sale', 'refund', 'opening', 'receipt', 'returned']),
  number: z.string(),
  /** What they owe more (positive) or less (negative). */
  amountFils: z.int(),
  balanceFils: z.int(),
})

export const AccountStatement = z.object({
  account: HouseAccount,
  seller: z.object({
    legalName: z.string(),
    legalNameAr: z.string().nullable(),
    trn: z.string().nullable(),
  }),
  /** The companies to choose between. Empty while the business is one company. */
  companies: z.array(z.object({ id: Id, name: z.string() })),
  from: IsoDate,
  to: IsoDate,
  openingFils: z.int(),
  lines: z.array(StatementLine),
  closingFils: z.int(),
  open: z.array(OpenItem),
})
export type AccountStatement = z.infer<typeof AccountStatement>

export const AccountReceiptInput = z
  .object({
    /** The company that was paid, where there are several. Left out: the first. */
    entityId: Id.optional(),
    date: IsoDate,
    method: z.enum(['bank', 'cash', 'cheque']),
    amountFils: z.int().positive(),
    reference: z.string().trim().max(60).nullish(),
    /** Cheques only: the date written on it. */
    chequeDate: IsoDate.nullish(),
    bankName: z.string().trim().max(80).nullish(),
    /** Which invoices it pays. Left out: the oldest first. */
    allocations: z
      .array(z.object({ chargeId: Id, amountFils: z.int().positive() }))
      .max(200)
      .optional(),
  })
  .refine((r) => r.method !== 'cheque' || (r.chequeDate && r.reference), {
    path: ['reference'],
    message: 'Enter the cheque number and the date written on it',
  })
export type AccountReceiptInput = z.infer<typeof AccountReceiptInput>

export const OpeningChargeInput = z.object({
  number: z.string().trim().min(1).max(60),
  date: IsoDate,
  amountFils: z.int().positive(),
})

export const VatPaymentInput = z.object({
  /** The last day of the filed return's period. */
  periodTo: IsoDate,
  /** Left out for the company itself. */
  entityId: Id.optional(),
  date: IsoDate,
  /** Paid to the tax office; below zero: given back. */
  amountFils: z.int(),
  /** The VAT the return claimed back, which comes off what was claimed. */
  claimedFils: z.int(),
})
export type VatPaymentInput = z.infer<typeof VatPaymentInput>

export const VatPayment = z.object({
  entityId: Id.nullable(),
  periodTo: IsoDate,
  date: IsoDate,
  amountFils: z.int(),
})
export type VatPayment = z.infer<typeof VatPayment>

export const LOAN_METHODS = ['equal_payments', 'equal_principal'] as const

export const LoanInput = z.object({
  lender: Name,
  takenOn: IsoDate,
  principalFils: z.int().positive(),
  /** Yearly interest in basis points: 650 is 6.5 percent. */
  rateBp: z.int().min(0).max(10_000),
  months: z.int().min(1).max(360),
  firstDue: IsoDate,
  method: z.enum(LOAN_METHODS).default('equal_payments'),
  /** False: a loan that was running before the books started. Nothing arrives in the bank. */
  receivedInBank: z.boolean().default(true),
  note: z.string().trim().max(300).nullish(),
})
export type LoanInput = z.input<typeof LoanInput>

export const Instalment = z.object({
  id: Id,
  number: z.int(),
  dueDate: IsoDate,
  principalFils: z.int(),
  interestFils: z.int(),
  paidOn: IsoDate.nullable(),
})
export type Instalment = z.infer<typeof Instalment>

export const Loan = z.object({
  id: Id,
  lender: z.string(),
  takenOn: IsoDate,
  principalFils: z.int(),
  rateBp: z.int(),
  note: z.string().nullable(),
  /** Still to repay, without interest. */
  owedFils: z.int(),
  instalments: z.array(Instalment),
})
export type Loan = z.infer<typeof Loan>

export const LateEntry = z.object({
  id: Id,
  originalDate: IsoDate,
  bookedOn: IsoDate,
  postedAt: IsoDateTime,
  memoKey: z.string(),
  memo: z.record(z.string(), z.union([z.string(), z.number()])),
  note: z.string().nullable(),
  totalFils: z.int(),
})
export type LateEntry = z.infer<typeof LateEntry>

export const MONTH_STEPS = [
  'over',
  'sales_matched',
  'bills_in',
  'accruals',
  'cash_explained',
  'bank_imported',
  'bank_matched',
  'cheques_done',
  'loans_paid',
  'payroll',
  'payouts_waiting',
] as const
export const MonthEnd = z.object({
  month: z.string(),
  from: IsoDate,
  to: IsoDate,
  steps: z.array(
    z.object({
      key: z.enum(MONTH_STEPS),
      done: z.boolean(),
      count: z.int(),
      amountFils: z.int(),
      /** Where it is done. */
      link: z.string().nullable().optional(),
      /** Worth knowing, nothing to do. */
      info: z.boolean().optional(),
    }),
  ),
  /** The branches that have answered about costs not billed yet. */
  answeredBranches: z.array(Id.nullable()),
  closedThrough: IsoDate.nullable(),
  closed: z.boolean(),
  canClose: z.boolean(),
})
export type MonthEnd = z.infer<typeof MonthEnd>

export const FORECAST_KINDS = [
  'sales',
  'settlements',
  'cheques_in',
  'bills',
  'cheques_out',
  'rent',
  'loans',
  'wages',
  'vat',
  'suppliers_usual',
  'running_usual',
  'renewals',
  'what_if',
] as const
export const ForecastKind = z.enum(FORECAST_KINDS)
export type ForecastKind = z.infer<typeof ForecastKind>

export const RenewalRow = z.object({
  source: z.enum(['licence', 'staff']),
  /** The licence or permit, whose cost is entered here. Null for the staff's papers, priced on the staff cost page. */
  itemId: Id.nullable(),
  title: z.object({ en: z.string(), ar: z.string() }).nullable(),
  holderName: z.string(),
  staffKind: StaffCostKind.nullable(),
  /** How many people, for staff papers. */
  count: z.int(),
  date: IsoDate,
  costFils: z.int().nullable(),
})
export type RenewalRow = z.infer<typeof RenewalRow>

export const CashForecast = z.object({
  today: IsoDate,
  nowFils: z.int(),
  accounts: z.array(MoneyBalance),
  limitFils: z.int(),
  weeks: z.array(
    z.object({
      from: IsoDate,
      to: IsoDate,
      items: z.array(z.object({ kind: ForecastKind, amountFils: z.int() })),
      closingFils: z.int(),
    }),
  ),
  /** The first week that ends below the limit. */
  warningWeek: IsoDate.nullable(),
  /** Cheques handed over that fall when the money is gone. */
  uncovered: z.array(z.object({ date: IsoDate, party: z.string(), amountFils: z.int() })),
})
export type CashForecast = z.infer<typeof CashForecast>

export const WhatIfQuery = z.object({
  /** One change to try: positive is extra money in, negative extra cost. */
  amountFils: z.coerce.number().int().optional(),
  date: IsoDate.optional(),
  monthly: z.enum(['true', 'false']).optional(),
  /** Change of usual sales in basis points, -2000 is a fifth less. */
  salesBp: z.coerce.number().int().min(-10_000).max(10_000).optional(),
})

export const LedgerSettings = z.object({
  /** Warn before the money goes below this. */
  minimumCashFils: PositiveFils,
  /** VAT is filed every one or three months. */
  vatPeriodMonths: z.union([z.literal(1), z.literal(3)]),
  /** A month in which a quarterly VAT period starts. */
  vatFirstMonth: z.int().min(1).max(3),
  /** The month the financial year ends with. Left out: December. */
  yearEndMonth: z.int().min(1).max(12).optional(),
})
export type LedgerSettings = z.infer<typeof LedgerSettings>

export const CorporateTax = z.object({
  year: z.int(),
  revenueFils: z.int(),
  profitFils: z.int(),
  addBackFils: z.int(),
  taxableFils: z.int(),
  /** Of it, what a free zone person states as qualifying income: taxed at 0%. */
  qualifyingFils: z.int(),
  smallBusinessRelief: z.boolean(),
  thresholdFils: z.int(),
  rateBp: z.int(),
  taxFils: z.int(),
  needsAudit: z.boolean(),
  /** What the business answered about itself. Asked, never guessed. */
  profile: z.lazy(() => CorporateTaxProfile).optional(),
})
export type CorporateTax = z.infer<typeof CorporateTax>

const Asked = z.enum(['unasked', 'yes', 'no'])
export const CorporateTaxProfile = z.object({
  /** A Qualifying Free Zone Person gets no small business relief and needs audited accounts. */
  freeZonePerson: Asked,
  /** The companies file corporate tax as one tax group, which needs audited accounts. */
  taxGroup: Asked,
  /** Years whose return was marked as filed. */
  filedYears: z.array(z.int()),
  /** A free zone person's profit from qualifying activities, year by year. What qualifies is for their adviser. */
  qualifying: z.array(z.object({ year: z.int(), profitFils: z.int().min(0) })).optional(),
})
export type CorporateTaxProfile = z.infer<typeof CorporateTaxProfile>

export const BudgetRow = z.object({
  group: z.enum(['sales', 'food', 'staff', 'other']),
  budgetFils: z.int().nullable(),
  actualFils: z.int(),
})

export const EXPORT_FORMATS = ['general', 'xero', 'quickbooks', 'zoho', 'tally', 'odoo'] as const
export const ExportFormat = z.enum(EXPORT_FORMATS)
export type ExportFormat = z.infer<typeof ExportFormat>

const Month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
const Range = z.object({ from: IsoDate, to: IsoDate, branchId: Id.optional() })

export const BankReport = z.object({
  /** The first and last day of the twelve full months. */
  from: IsoDate,
  to: IsoDate,
  months: z.array(z.object({ month: Month, incomeFils: z.int(), costFils: z.int(), moneyFils: z.int() })),
  /** Still to repay on loans today, without interest. */
  loansFils: z.int(),
})
export type BankReport = z.infer<typeof BankReport>

export const FinancialYear = z.object({
  from: IsoDate,
  to: IsoDate,
  state: z.enum(['open', 'closed', 'filed']),
  /** The last day has passed, so it can be closed. */
  over: z.boolean(),
  /** Income less costs. For a closed or filed year, as it was closed or filed. */
  resultFils: z.int(),
  /** Income less costs as the books have it today. */
  nowResultFils: z.int(),
  /** Written into the year after it was closed. */
  changes: z.array(
    z.object({
      date: IsoDate,
      memoKey: z.string(),
      memo: z.record(z.string(), z.union([z.string(), z.number()])),
      note: z.string().nullable(),
      totalFils: z.int(),
      /** Null where the system or a venue's server wrote it. */
      by: z.string().nullable(),
      postedAt: IsoDateTime,
    }),
  ),
  /** The closing entry: what brings each income and cost account back to nothing. */
  closing: z.array(
    z.object({
      code: z.string(),
      name: z.string(),
      nameAr: z.string(),
      debitFils: z.int(),
      creditFils: z.int(),
    }),
  ),
})
export type FinancialYear = z.infer<typeof FinancialYear>
const YearEnd = z.object({ yearEnd: IsoDate })

export const ledgerApi = {
  profitNow: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/profit-now',
    summary: 'Am I making money: today, this week and this month',
    access: 'ledger.view',
    query: z.object({ branchId: Id.optional(), brandId: Id.optional() }),
    response: ProfitNow,
  }),
  lines: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/lines',
    summary: 'What is behind a figure',
    access: 'ledger.view',
    query: Range.extend({
      group: z.enum(['sales', 'food', 'staff', 'other', 'cash']).optional(),
      accountId: Id.optional(),
      brandId: Id.optional(),
      limit: Shown.shape.limit,
    }),
    response: counted(LedgerLine),
  }),
  statements: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/statements',
    summary: 'Profit and loss, balance sheet, trial balance and cash flow',
    access: 'ledger.view',
    query: Range.extend({ entityId: Id.optional() }),
    response: Statements,
  }),
  accounts: endpoint({
    method: 'GET',
    path: '/ledger/accounts',
    summary: 'Chart of accounts',
    access: 'session',
    response: z.array(Account),
  }),
  addAccount: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/accounts',
    summary: 'Add an account',
    access: 'ledger.manage',
    body: z.object({
      code: z.string().regex(/^\d{4,6}$/),
      name: Name,
      nameAr: Name,
      type: AccountType,
      group: AccountGroup,
    }),
    response: Account,
  }),
  journal: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/journal',
    summary: 'Journal entries, newest first',
    access: 'ledger.view',
    query: Page.extend({ from: IsoDate.optional(), to: IsoDate.optional() }),
    response: paged(JournalEntry),
  }),
  postJournal: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/journal',
    summary: 'Post a manual entry',
    access: 'ledger.manage',
    body: z.object({
      date: IsoDate,
      branchId: Id.nullable(),
      /** A correction dated in a closed financial year that is not filed yet. */
      intoClosedYear: z.boolean().optional(),
      note: z.string().trim().min(2).max(300),
      lines: z.array(JournalLine).min(2).max(100),
    }),
    response: Ok,
  }),
  entryQuestions: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/questions',
    summary: 'Questions asked about entries of the books, with their answers',
    access: 'ledger.view',
    query: Shown,
    response: counted(EntryQuestion),
  }),
  askAboutEntry: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/journal/:id/questions',
    summary: 'Ask about one entry',
    access: 'ledger.ask',
    wholeCompany: true,
    params: IdParams,
    body: z.object({ question: z.string().trim().min(1).max(500) }),
    response: Ok,
  }),
  answerQuestion: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/questions/:id/answer',
    summary: 'Answer a question about an entry',
    access: 'ledger.manage',
    wholeCompany: true,
    params: IdParams,
    body: z.object({ answer: z.string().trim().min(1).max(1000) }),
    response: Ok,
  }),
  reverseEntry: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/journal/:id/reverse',
    summary: 'Correct an entry by posting its opposite',
    access: 'ledger.manage',
    params: IdParams,
    // An entry matched to the bank statement is reversed only when that is meant: the match is opened.
    body: z.object({ date: IsoDate, unmatch: z.boolean().optional() }),
    response: Ok,
  }),
  lock: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/lock',
    summary: 'Up to which day the books are closed',
    access: 'ledger.view',
    response: z.object({ through: IsoDate.nullable(), lockedAt: IsoDateTime.nullable() }),
  }),
  years: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/years',
    summary: 'The financial years, where each stands and what closing it moves',
    access: 'ledger.view',
    response: z.array(FinancialYear),
  }),
  closeYear: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/years/close',
    summary: 'Close a financial year that is over',
    access: 'ledger.manage',
    wholeCompany: true,
    body: YearEnd,
    response: Ok,
  }),
  reopenYear: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/years/reopen',
    summary: 'Take the closing of a year back, before it is filed',
    access: 'ledger.manage',
    wholeCompany: true,
    body: YearEnd,
    response: Ok,
  }),
  fileYear: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/years/file',
    summary: 'Mark a closed year as filed: it changes no more',
    access: 'ledger.manage',
    wholeCompany: true,
    body: YearEnd,
    response: Ok,
  }),
  closePeriod: endpoint({
    only: 'cloud',
    method: 'PUT',
    path: '/ledger/lock',
    summary: 'Close the books up to a day',
    access: 'ledger.manage',
    body: z.object({ through: IsoDate }),
    response: Ok,
  }),

  listExpenses: endpoint({
    method: 'GET',
    path: '/ledger/expenses',
    summary: 'Expenses entered by hand',
    access: 'ledger.record_expenses',
    query: Range.partial().extend(Shown.shape),
    response: counted(Expense),
  }),
  addExpense: endpoint({
    method: 'POST',
    path: '/ledger/expenses',
    summary: 'Record an expense',
    access: 'ledger.record_expenses',
    body: ExpenseInput,
    response: Expense,
  }),
  cancelExpense: endpoint({
    method: 'POST',
    path: '/ledger/expenses/:id/cancel',
    summary: 'Cancel a wrong expense',
    access: 'ledger.record_expenses',
    params: IdParams,
    // An expense already matched to the bank statement is cancelled only when that is meant: the match is opened.
    body: z.object({ unmatch: z.boolean().optional() }).optional(),
    response: Ok,
  }),
  listRecurring: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/recurring',
    summary: 'Repeating costs',
    access: 'ledger.view',
    response: z.array(Recurring),
  }),
  addRecurring: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/recurring',
    summary: 'Add rent, a licence or another repeating cost',
    access: 'ledger.pay_suppliers',
    body: RecurringInput,
    response: Ok,
  }),
  stopRecurring: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/recurring/:id/stop',
    summary: 'Stop a repeating cost and cancel its waiting cheques',
    access: 'ledger.pay_suppliers',
    params: IdParams,
    response: Ok,
  }),
  money: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/money',
    summary: 'What is in the bank, safe, drawers and petty cash',
    access: 'ledger.record_expenses',
    response: z.array(MoneyBalance),
  }),
  transfer: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/transfers',
    summary: 'Move money between drawer, safe, petty cash and bank',
    access: 'ledger.record_expenses',
    body: z.object({
      date: IsoDate,
      fromAccountId: Id,
      toAccountId: Id,
      amountFils: z.int().positive(),
      branchId: Id.nullable(),
      note: z.string().trim().max(300).nullish(),
    }),
    response: Ok,
  }),

  openBills: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/bills',
    summary: 'Supplier bills still to pay',
    access: 'ledger.pay_suppliers',
    response: z.array(OpenBill),
  }),
  pay: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/payments',
    summary: 'Pay one supplier for one or more bills',
    access: 'ledger.pay_suppliers',
    body: SupplierPayInput,
    response: SupplierPayment,
  }),
  getPayment: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/payments/:id',
    summary: 'A payment voucher',
    access: 'ledger.pay_suppliers',
    params: IdParams,
    response: SupplierPayment,
  }),
  listCheques: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/cheques',
    summary: 'Cheques and planned payments',
    access: 'ledger.pay_suppliers',
    response: z.array(Cheque),
  }),
  receiveCheque: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/cheques',
    summary: 'Record a post-dated cheque you were given',
    access: 'ledger.pay_suppliers',
    body: ReceivedChequeInput,
    response: Ok,
  }),
  settleCheque: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/cheques/:id/:action',
    summary: 'A cheque cleared, bounced or was cancelled',
    access: 'ledger.pay_suppliers',
    params: IdParams.extend({ action: z.enum(['clear', 'bounce', 'cancel']) }),
    body: z.object({ date: IsoDate }),
    response: Ok,
  }),

  bank: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/bank',
    summary: 'Bank statement lines and what they match',
    access: 'ledger.manage',
    // The newest lines of the statement. The figures count every line, shown or not.
    query: z.object({ limit: z.coerce.number().int().min(1).max(100_000).default(1_000) }),
    response: Bank,
  }),
  importBank: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/bank/import',
    summary: 'Add lines of a bank statement',
    access: 'ledger.manage',
    body: z.object({ rows: z.array(BankRow).min(1).max(5_000) }),
    response: z.object({ added: z.int(), known: z.int() }),
  }),
  matchBankLine: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/bank/:id/match',
    summary: 'Say what a statement line is',
    access: 'ledger.manage',
    params: IdParams,
    body: z.union([
      z.object({ kind: z.enum(['entry', 'cheque']), targetId: Id }),
      /** Not in the books yet: post it against this account. */
      z.object({ kind: z.literal('new'), accountId: Id, branchId: Id.nullable() }),
    ]),
    response: Ok,
  }),
  unmatchBankLine: endpoint({
    only: 'cloud',
    method: 'DELETE',
    path: '/ledger/bank/:id/match',
    summary: 'Undo a match',
    access: 'ledger.manage',
    params: IdParams,
    response: Ok,
  }),

  renewals: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/renewals',
    summary: 'Licences, permits and staff papers to renew in the forecast weeks',
    access: 'ledger.view',
    response: z.array(RenewalRow),
  }),
  cashForecast: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/cash-forecast',
    summary: 'Money now and in the coming 13 weeks',
    access: 'ledger.view',
    query: WhatIfQuery,
    response: CashForecast,
  }),
  settings: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/settings',
    summary: 'Cash limit and VAT period',
    access: 'ledger.view',
    response: LedgerSettings,
  }),
  saveSettings: endpoint({
    only: 'cloud',
    method: 'PUT',
    path: '/ledger/settings',
    summary: 'Change cash limit and VAT period',
    access: 'ledger.manage',
    body: LedgerSettings,
    response: LedgerSettings,
  }),
  saveCorporateTaxProfile: endpoint({
    only: 'cloud',
    method: 'PUT',
    path: '/ledger/corporate-tax/profile',
    summary: 'Free zone and tax group answers, and the years already filed',
    access: 'ledger.manage',
    wholeCompany: true,
    body: CorporateTaxProfile,
    response: CorporateTaxProfile,
  }),
  corporateTax: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/corporate-tax',
    summary: 'Corporate tax working paper for a calendar year',
    access: 'ledger.view',
    query: z.object({
      year: z.coerce.number().int().min(2023).max(2100),
      addBackFils: z.coerce.number().int().min(0).optional(),
    }),
    response: CorporateTax,
  }),
  budget: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/budget',
    summary: 'Budget against actual for a month',
    access: 'ledger.view',
    query: z.object({ month: Month, branchId: Id.optional() }),
    response: z.array(BudgetRow),
  }),
  saveBudget: endpoint({
    only: 'cloud',
    method: 'PUT',
    path: '/ledger/budget',
    summary: 'Set the budget of a month',
    access: 'ledger.manage',
    body: z.object({
      month: Month,
      branchId: Id.nullable(),
      rows: z.array(
        z.object({ group: z.enum(['sales', 'food', 'staff', 'other']), amountFils: PositiveFils.nullable() }),
      ),
    }),
    response: Ok,
  }),
  exportJournal: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/export',
    summary: 'Journal for an outside accountant or their software',
    access: 'ledger.view',
    query: z.object({ from: IsoDate, to: IsoDate, format: ExportFormat }),
    response: z.object({ fileName: z.string(), content: z.string(), entries: z.int() }),
  }),

  listAssets: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/assets',
    summary: 'Equipment and fit-out, with what each is still worth',
    access: 'ledger.view',
    response: z.array(Asset),
  }),
  addAsset: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/assets',
    summary: 'Record equipment bought or already owned',
    access: 'ledger.pay_suppliers',
    body: AssetInput,
    response: Ok,
  }),
  disposeAsset: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/assets/:id/dispose',
    summary: 'Sell or throw away equipment',
    access: 'ledger.pay_suppliers',
    params: IdParams,
    body: DisposalInput,
    response: Ok,
  }),
  assetSale: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/assets/:id/sale',
    summary: 'The tax invoice of a sold asset',
    access: 'ledger.view',
    params: IdParams,
    response: AssetSale,
  }),
  vatPayments: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/vat-payments',
    summary: 'Which filed returns have been paid or refunded',
    access: 'ledger.view',
    response: z.array(VatPayment),
  }),
  recordVatPayment: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/vat-payments',
    summary: 'Record that the VAT of a return was paid or given back',
    access: 'ledger.manage',
    wholeCompany: true,
    body: VatPaymentInput,
    response: Ok,
  }),
  listLoans: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/loans',
    summary: 'Loans and their instalments',
    access: 'ledger.view',
    response: z.array(Loan),
  }),
  addLoan: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/loans',
    summary: 'Record a loan and its instalments',
    access: 'ledger.pay_suppliers',
    body: LoanInput,
    response: Ok,
  }),
  payInstalment: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/instalments/:id/pay',
    summary: 'An instalment was paid from the bank',
    access: 'ledger.pay_suppliers',
    params: IdParams,
    /** interestFils: what the bank really charged, when it differs from the plan. */
    body: z.object({ date: IsoDate, interestFils: PositiveFils.optional() }),
    response: Ok,
  }),
  settleLoan: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/loans/:id/settle',
    summary: 'Repay all that is left of a loan early',
    access: 'ledger.pay_suppliers',
    params: IdParams,
    body: z.object({ date: IsoDate, feeFils: PositiveFils.default(0) }),
    response: Ok,
  }),
  lateEntries: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/late-entries',
    summary: 'What arrived for days that were already closed',
    access: 'ledger.view',
    query: Shown,
    response: counted(LateEntry),
  }),

  houseAccounts: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/house-accounts',
    summary: 'Customers who pay later, what they owe and how late',
    access: 'ledger.receivables',
    response: z.array(HouseAccount),
  }),
  houseAccountChoices: endpoint({
    method: 'GET',
    path: '/ledger/house-account-choices',
    summary: 'Accounts a till can put a bill on, with what each may still take',
    // Whoever takes payments: putting a bill on one still needs its own permission or a manager's PIN.
    access: 'payments.take',
    scope: 'branch',
    response: z.array(
      z.object({
        id: Id,
        name: z.string(),
        nameAr: z.string().nullable(),
        blocked: z.boolean(),
        owedFils: z.int(),
        /** Null: no limit. */
        availableFils: z.int().nullable(),
        /** The account names who may sign: one of `people` has to be chosen. */
        named: z.boolean(),
        people: z.array(z.object({ id: Id, name: z.string(), leftFils: z.int().nullable() })),
      }),
    ),
  }),
  accountPeople: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/house-accounts/:id/people',
    summary: 'Who of a company may sign its bills',
    access: 'ledger.receivables',
    params: IdParams,
    response: z.array(AccountPerson),
  }),
  saveAccountPerson: endpoint({
    method: 'PUT',
    path: '/ledger/house-accounts/:id/people/:personId',
    summary: 'Name a person who may sign, with their limit for a month',
    access: 'ledger.receivables',
    wholeCompany: true,
    params: z.object({ id: Id, personId: Id }),
    body: AccountPersonInput,
    response: Ok,
  }),
  accountMonth: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/house-accounts/:id/month',
    summary: 'One month of an account for the company: who signed what',
    access: 'ledger.receivables',
    params: IdParams,
    query: z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) }),
    response: AccountMonth,
  }),
  saveHouseAccount: endpoint({
    only: 'cloud',
    method: 'PUT',
    path: '/ledger/house-accounts/:id',
    summary: 'Add or change a customer who pays later',
    access: 'ledger.receivables',
    params: IdParams,
    body: HouseAccountInput,
    response: Ok,
  }),
  accountStatement: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/house-accounts/:id/statement',
    summary: 'Statement of one account',
    access: 'ledger.receivables',
    params: IdParams,
    // Each company that sells has a statement of its own: left out, it is the first one's.
    query: z.object({ from: IsoDate.optional(), to: IsoDate.optional(), entityId: Id.optional() }),
    response: AccountStatement,
  }),
  receiveFromAccount: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/house-accounts/:id/receipts',
    summary: 'Money received from an account, for one or several invoices',
    access: 'ledger.receivables',
    params: IdParams,
    body: AccountReceiptInput,
    response: Ok,
  }),
  addOpeningCharge: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/house-accounts/:id/charges',
    summary: 'An invoice from before the books started that is still unpaid',
    access: 'ledger.receivables',
    params: IdParams,
    body: OpeningChargeInput,
    response: Ok,
  }),
  recordReminder: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/house-accounts/:id/reminders',
    summary: 'Note that a reminder was sent',
    access: 'ledger.receivables',
    params: IdParams,
    response: Ok,
  }),

  bankReport: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/bank-report',
    summary: 'Twelve months of income, costs and money, for a bank or an investor',
    access: 'ledger.view',
    response: BankReport,
  }),
  answerAccruals: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/month-end/accruals',
    summary: 'Say what a month used and was not billed for yet; no items means nothing',
    access: 'ledger.manage',
    body: z.object({
      month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
      branchId: Id.nullable(),
      items: z
        .array(
          z.object({
            accountId: Id,
            amountFils: z.int().positive(),
            note: z.string().trim().min(1).max(200),
          }),
        )
        .max(50),
    }),
    // A second sending books nothing and gives back the first answer.
    response: z.object({ id: Id, fils: z.int() }),
  }),
  takeBackAccruals: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/ledger/month-end/accruals/take-back',
    summary: 'Take a month’s costs not billed yet back in full, and ask again',
    access: 'ledger.manage',
    wholeCompany: true,
    body: z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) }),
    response: Ok,
  }),
  monthEnd: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/month-end',
    summary: 'What is left to do before a month is closed',
    access: 'ledger.view',
    query: z.object({ month: Month }),
    response: MonthEnd,
  }),
}
