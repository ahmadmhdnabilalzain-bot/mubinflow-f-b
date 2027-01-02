export * from './treats.ts'

import { z } from 'zod'
import { RewardRef } from '../guests/index.ts'
import { Check, OrderHistoryDetail } from '../ordering/index.ts'
import { Phone } from '../reservations/index.ts'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDate, IsoDateTime, Language, Ok, Page, paged } from '../shared/fields.ts'
import { WalletLinks } from '../shared/wallet.ts'
import { Buyer, PaymentMethod, ReceiptDocument } from '../tax/index.ts'

/** Public contract of the payments module: endpoints, schemas and types. */

/** A payment company's short name, such as "stripe". The server knows which ones there are. */
export const GatewayProvider = z.string().regex(/^[a-z0-9_]{2,30}$/)
export type GatewayProvider = z.infer<typeof GatewayProvider>

export const OnlinePaymentState = z.enum(['waiting', 'paid', 'failed', 'in_doubt'])
export type OnlinePaymentState = z.infer<typeof OnlinePaymentState>

const Words = z.object({ en: z.string(), ar: z.string() })

/** One thing the venue types in from its own account with a payment company. */
export const GatewayField = z.object({
  key: z.string(),
  label: Words,
  hint: Words.optional(),
  secret: z.boolean(),
  /** pay: nothing works without it. callback: payments work, and are only heard of by asking. */
  need: z.enum(['pay', 'callback', 'optional']),
  options: z.array(z.object({ value: z.string(), label: Words })).optional(),
})
export type GatewayField = z.infer<typeof GatewayField>

/** What a payment company is and can do, as its driver declares it. The settings page is built from this. */
export const GatewayCompanyInfo = z.object({
  id: GatewayProvider,
  name: Words,
  kind: z.enum(['card', 'pay_later', 'bank']),
  /** The guest gives a mobile number first. */
  asksPhone: z.boolean().optional(),
  fields: z.array(GatewayField),
  can: z.object({
    hostedPage: z.boolean(),
    refunds: z.enum(['full_and_part', 'full', 'none']),
    repeatableRefunds: z.boolean(),
    holdAndCapture: z.boolean(),
    wallets: z.array(z.enum(['apple_pay', 'google_pay', 'samsung_pay'])),
    payByLink: z.boolean(),
    news: z.enum(['webhook', 'polling']),
    webhookByHand: z.boolean().optional(),
    payLater: z.boolean(),
  }),
  /** False: not yet tried with a real account. */
  confirmed: z.boolean(),
})
export type GatewayCompanyInfo = z.infer<typeof GatewayCompanyInfo>

export const GatewaySettings = z.object({
  /** Null: guests cannot pay online. */
  provider: GatewayProvider.nullable(),
  /** The company's own practice mode: no money moves. */
  testMode: z.boolean(),
  /** The last characters of the stored key, to recognise it. The key itself is never shown again. */
  keyHint: z.string().nullable(),
  /** The stored fields that are not secret. */
  values: z.record(z.string(), z.string()),
  /** The secret fields that are stored. */
  saved: z.array(z.string()),
  /** To be entered at the company, or sent with each payment. Null until one is saved. */
  webhookUrl: z.string().nullable(),
  /** The fields still needed before everything works. */
  missing: z.array(z.string()),
  /** Every payment company that can be chosen. */
  companies: z.array(GatewayCompanyInfo),
  /** Companies switched on beside the card one, such as Tabby or Aani. */
  beside: z
    .array(
      z.object({
        provider: GatewayProvider,
        testMode: z.boolean(),
        values: z.record(z.string(), z.string()),
        saved: z.array(z.string()),
        missing: z.array(z.string()),
      }),
    )
    .default([]),
})
export type GatewaySettings = z.infer<typeof GatewaySettings>

export const GatewayInput = z.object({
  provider: GatewayProvider.nullable(),
  /** Switches this one company off and leaves the others on. */
  off: z.boolean().optional(),
  testMode: z.boolean().default(false),
  /** By field key. An empty secret keeps the stored one. */
  fields: z.record(z.string().max(40), z.string().trim().max(5000)).default({}),
  /** The same as fields.secretKey and fields.webhookSecret. */
  secretKey: z.string().trim().max(300).optional(),
  webhookSecret: z.string().trim().max(300).optional(),
})
export type GatewayInput = z.input<typeof GatewayInput>

export const GatewayCheck = z.object({
  ok: z.boolean(),
  problem: z.enum(['keys', 'unreachable']).nullable(),
  /** When the company turned the keys away: the fields to copy again. It does not say which of them. */
  fields: z.array(z.string()),
})
export type GatewayCheck = z.infer<typeof GatewayCheck>

const Fils = z.int().min(0).max(100_000_000)
const Note = z.string().trim().max(200)
const Reason = z.string().trim().min(2).max(300)

/** What a cashier can take at the till. Online money comes from the guest's own phone. */
export const TILL_METHODS = [
  'cash',
  'gift_card',
  'store_credit',
  'deposit',
  'room_charge',
  'house_account',
  'staff_meal',
  'owner',
  'bank_transfer',
] as const
export const TillMethod = z.enum(TILL_METHODS)
export type TillMethod = z.infer<typeof TillMethod>

/** Currencies a till may take as notes. */
export const Currency = z.enum(['USD', 'EUR', 'GBP', 'SAR', 'OMR', 'KWD', 'BHD', 'QAR', 'INR'])
export type Currency = z.infer<typeof Currency>

/** rateMicros: what one unit is worth in dirhams, in millionths. The owner sets it. */
export const CurrencyRate = z.object({ code: Currency, rateMicros: z.int().min(1_000).max(100_000_000) })

/** A sum of foreign notes, in hundredths of the unit. */
const ForeignSum = z.object({ currency: Currency, minor: z.int().min(0).max(100_000_000) })

export const TillSettings = z.object({
  /** Cash is rounded to this. 25 fils is the smallest coin in everyday use; 1 turns rounding off. */
  coinFils: z.int().min(1).max(100),
  /** A drawer that differs by more than this needs an explanation. */
  explainAboveFils: Fils,
  /** manual: the cashier keys the amount into a stand-alone terminal. connected: the till sends it. */
  terminal: z.enum(['manual', 'connected']),
  /**
   * While a venue server is cut off, the balance of a gift card or credit may be old: one card pays at most this
   * until the line is back. 0: none at all.
   */
  offlineCardFils: Fils.default(20_000),
  /** Money back on one bill above this needs a manager. 0 sets no limit. */
  refundLimitFils: Fils.default(50_000),
  /** Money given back onto a gift card that has run out is good for this many months from that day. */
  refundedCardMonths: z.int().min(6).max(120).default(12),
  /** A pay-out from the drawer above this needs a manager. 0 sets no limit. */
  payOutLimitFils: Fils.default(20_000),
  /** None: only dirhams are taken. */
  currencies: z
    .array(CurrencyRate)
    .max(9)
    .refine((list) => new Set(list.map((c) => c.code)).size === list.length, 'Each currency once')
    .default([]),
})
export type TillSettings = z.infer<typeof TillSettings>

export const ShiftSummary = z.object({
  id: Id,
  number: z.int(),
  drawer: z.string(),
  userId: Id,
  userName: z.string(),
  businessDay: IsoDate,
  openedAt: IsoDateTime,
  openingFloatFils: z.int(),
  status: z.enum(['open', 'closed']),
  /** The cash was counted and the shift is not yet closed. */
  counted: z.boolean(),
  closedAt: IsoDateTime.nullable(),
  closedByName: z.string().nullable(),
  /** Only known once closed, so that counting stays blind. */
  expectedCashFils: z.int().nullable(),
  countedCashFils: z.int().nullable(),
  differenceReason: z.string().nullable(),
})
export type ShiftSummary = z.infer<typeof ShiftSummary>

export const MoneyLine = z.object({
  method: PaymentMethod,
  count: z.int(),
  amountFils: z.int(),
  tipFils: z.int(),
})
export type MoneyLine = z.infer<typeof MoneyLine>

export const CashMovementKind = z.enum(['float', 'pay_in', 'pay_out', 'safe_drop', 'bank_deposit', 'no_sale'])
export type CashMovementKind = z.infer<typeof CashMovementKind>

export const CashMovement = z.object({
  id: Id,
  at: IsoDateTime,
  kind: CashMovementKind,
  amountFils: z.int(),
  reason: z.string(),
  by: z.string(),
  approvedBy: z.string().nullable(),
})

export const TipLine = z.object({ staffId: Id.nullable(), name: z.string().nullable(), tipFils: z.int() })

/** X report while the shift is open, Z report once it is closed; for a whole trading day, all shifts together. */
export const MoneyReport = z.object({
  businessDay: IsoDate,
  taken: z.array(MoneyLine),
  givenBack: z.array(MoneyLine),
  tips: z.array(TipLine),
  /** Money received before a sale, such as deposits. */
  advancesFils: z.int(),
  cash: z.object({
    floatFils: z.int(),
    /** Cash for bills. */
    salesFils: z.int(),
    /** Cash that is no sale yet: gift cards, passes, deposits and money paid on an account. */
    aheadFils: z.int(),
    tipsFils: z.int(),
    refundsFils: z.int(),
    payInFils: z.int(),
    payOutFils: z.int(),
    droppedFils: z.int(),
    /** Foreign notes taken, at their value: in the drawer, but not among its dirhams. */
    foreignFils: z.int(),
    foreign: z.array(z.object({ currency: Currency, minor: z.int(), fils: z.int() })),
    expectedFils: z.int(),
    countedFils: z.int().nullable(),
    /** Of what is expected, what is in drawers that nobody has closed and counted yet. */
    stillOpenFils: z.int(),
    /** Moved to the safe as drawers were closed, after they were counted. */
    closingDropFils: z.int(),
    /** Counted less expected, over the drawers closed. Null until all are. */
    differenceFils: z.int().nullable(),
  }),
  /** Each closed drawer that was out, and what was said about it. */
  differences: z.array(
    z.object({
      drawer: z.string(),
      name: z.string(),
      differenceFils: z.int(),
      reason: z.string().nullable(),
    }),
  ),
  noSales: z.int(),
  movements: z.array(CashMovement),
})
export type MoneyReport = z.infer<typeof MoneyReport>

export const ShiftReport = MoneyReport.extend({ shift: ShiftSummary })
export type ShiftReport = z.infer<typeof ShiftReport>

export const DayReport = MoneyReport.extend({
  shifts: z.array(ShiftSummary),
  /** Drawers of this day or an earlier one that nobody has closed yet. */
  openDrawers: z.array(z.object({ drawer: z.string(), userName: z.string(), businessDay: IsoDate })),
  /** Cash of this day that went through a drawer opened another day, and is counted there. */
  cashInOtherDaysFils: z.int(),
})
export type DayReport = z.infer<typeof DayReport>

export const Till = z.object({
  shift: ShiftSummary.nullable(),
  /** Payments somebody has to decide about. */
  doubts: z.int(),
  /** Deposits left over from a paid bill, not yet given back. */
  depositsToReturn: z.int().default(0),
  settings: TillSettings,
  onlineEnabled: z.boolean(),
  /** Foreign notes my open shift has taken, to be counted when it closes. No amounts: counting is blind. */
  foreignHeld: z.array(Currency),
  /** What the last person left in each drawer, by its name. */
  drawers: z.array(z.object({ drawer: z.string(), leftFils: z.int(), openBy: z.string().nullable() })),
})
export type Till = z.infer<typeof Till>

export const CheckPayment = z.object({
  id: Id,
  method: PaymentMethod,
  amountFils: z.int(),
  tipFils: z.int(),
  takenAt: IsoDateTime,
  by: z.string().nullable(),
  detail: z.string().nullable(),
})

export const Attempt = z.object({
  id: Id,
  kind: z.enum(['charge', 'refund']),
  method: z.enum(['card', 'online']),
  state: z.enum(['waiting', 'paid', 'failed', 'in_doubt']),
  /** Why it is in doubt. */
  problem: z.string().nullable(),
  /** The money is known to have arrived, but is on no bill. */
  received: z.boolean(),
  amountFils: z.int(),
  tipFils: z.int(),
  startedAt: IsoDateTime,
  by: z.string().nullable(),
  provider: z.string(),
  /** Which bill, as people know it. */
  about: z.string().nullable(),
  checkId: Id.nullable(),
  /** How much of the received money the bill could still take. */
  openFils: z.int().nullable(),
  /** The company on the bill, and whether its address must be added before the bill can be invoiced. */
  buyer: Buyer.nullable(),
  buyerAddressMissing: z.boolean(),
})
export type Attempt = z.infer<typeof Attempt>

/** What becomes of deposit money a bill does not use. */
export const DepositChoiceKind = z.enum(['keep', 'give_back'])
export type DepositChoiceKind = z.infer<typeof DepositChoiceKind>

export const Deposit = z.object({
  id: Id,
  leftFils: z.int(),
  takenAt: IsoDateTime,
  method: PaymentMethod,
  /** The name given when it was taken at the till. */
  detail: z.string().nullable(),
  /** It belongs to the reservation or guest of this bill. */
  matches: z.boolean(),
  /** Whose booking it was taken for, and when that is. Null: taken at the till under `detail`. */
  who: z.string().nullable().default(null),
  forAt: IsoDateTime.nullable().default(null),
  /** The bill it was for is paid, and this much was not needed: it is the guest's. */
  toReturn: z.boolean().default(false),
  /** Somebody at the till said it is to be given back. */
  returnAsked: z.boolean().default(false),
  /** Held for this very order: it comes off its bill before any other money. */
  own: z.boolean().default(false),
  /** Somebody set it aside on this bill, on purpose. */
  setAside: DepositChoiceKind.nullable().default(null),
})
export type Deposit = z.infer<typeof Deposit>

export const PayView = z.object({
  checkId: Id,
  /** A practice bill: paying it takes no money. */
  practice: z.boolean(),
  orderId: Id,
  orderNumber: z.int(),
  checkNumber: z.int(),
  tableNames: z.array(z.string()),
  status: z.enum(['open', 'paid']),
  /** Opened again after it was closed: openFils below nothing is money to give back. */
  reopened: z.boolean(),
  /** What is on this bill. */
  lines: Check.shape.lines,
  /** What the total is made of, so that the screen can show how the prices come to it. */
  totals: Check.shape.totals,
  /** The company the invoice is for. */
  buyer: Buyer.nullable(),
  /** Over AED 10,000 a company's address is needed first: no money can be taken until it is given. */
  buyerAddressMissing: z.boolean(),
  totalFils: z.int(),
  openFils: z.int(),
  /** Being paid right now by a card or a guest's phone. */
  reservedFils: z.int(),
  /** What can be taken now. */
  freeFils: z.int(),
  /** What to ask for in cash: freeFils rounded to the coin. */
  cashDueFils: z.int(),
  waiterId: Id.nullable(),
  payments: z.array(CheckPayment),
  pending: z.array(Attempt),
  /** Change of the last cash taken on this bill, still this cashier's to hand over. */
  change: z.object({ paymentId: Id, fils: z.int() }).nullable(),
  deposits: z.array(Deposit),
  /** Of what is free to pay, what the order's own deposit takes: nobody is asked for it again. */
  heldFils: z.int().default(0),
  /** Passes of the guest on the bill that cover something on it. */
  passes: z.array(z.object({ accountId: Id, usesLeft: z.int(), label: z.string().nullable() })),
  /** Set while this venue is cut off from the cloud: the most one gift card or credit may pay until it is back. */
  offlineCardFils: z.int().nullable(),
  /** Store credit of the guest on the bill. */
  credit: z.array(z.object({ accountId: Id, balanceFils: z.int(), label: z.string().nullable() })),
  loyalty: z
    .object({
      /** Null where the house gives no points and this guest has none left over. */
      points: z.int().nullable(),
      rewards: z.array(
        z.object({
          rewardId: RewardRef,
          name: z.string(),
          nameAr: z.string().nullable(),
          amountFils: z.int().nullable(),
        }),
      ),
      applied: z.object({ rewardId: RewardRef, name: z.string(), nameAr: z.string().nullable() }).nullable(),
    })
    .nullable(),
  invoiceId: Id.nullable(),
  invoiceNumber: z.string().nullable(),
})
export type PayView = z.infer<typeof PayView>

export const UsePass = z.object({
  /** Made by the till, once for each use: sent again, nothing more is used. */
  paymentId: Id,
  code: z.string().trim().max(40).nullish(),
  /** One of the guest's passes, as offered on the pay screen. */
  accountId: Id.nullish(),
})

export const PassResult = z.object({
  uses: z.int(),
  /** What the pass paid of the bill. */
  paidFils: z.int(),
  openFils: z.int(),
  invoiceId: Id.nullable(),
})
export type PassResult = z.infer<typeof PassResult>

export const TakePayment = z.object({
  /** Made by the till, once for each payment: sent again, the money is not taken again. */
  paymentId: Id,
  method: TillMethod,
  /** Towards the bill, without the tip. */
  amountFils: Fils,
  tipFils: Fils.default(0),
  /** Whose tip it is. The waiter of the order when left out. */
  tipFor: Id.nullish(),
  /** Cash handed over, for the change. */
  tenderedFils: Fils.nullish(),
  /** A gift card or store credit code. */
  code: z.string().trim().max(40).nullish(),
  accountId: Id.nullish(),
  /** Who of a company signs, on an account that names its people. */
  personId: Id.nullish(),
  depositId: Id.nullish(),
  /** Room number, account or staff name, card slip number. */
  detail: Note.nullish(),
  /** Notes of another currency handed over, for a cash payment. Change is given in dirhams. */
  foreign: ForeignSum.extend({ minor: z.int().min(1).max(100_000_000) }).nullish(),
})
export type TakePayment = z.input<typeof TakePayment>

export const CollectAccountInput = z.object({
  /** Made by the till, once: sent again, the money is not counted again. */
  paymentId: Id,
  method: z.enum(['cash', 'card', 'bank_transfer']),
  amountFils: z.int().positive(),
})
export type CollectAccountInput = z.infer<typeof CollectAccountInput>

export const PayResult = z.object({
  changeFils: z.int(),
  openFils: z.int(),
  invoiceId: Id.nullable(),
})
export type PayResult = z.infer<typeof PayResult>

export const StartCardInput = z.object({
  paymentId: Id,
  amountFils: Fils,
  tipFils: Fils.default(0),
  tipFor: Id.nullish(),
})

export const AttemptResult = z.object({
  id: Id,
  state: z.enum(['waiting', 'paid', 'failed', 'in_doubt']),
  openFils: z.int(),
  invoiceId: Id.nullable(),
})

/** Money for something used later: a gift card, or credit put on a guest's account. */
export const SellValueInput = z.object({
  /** Made by the till, once for each sale: sent again, no money is taken and the same code is shown. */
  paymentId: Id,
  /** A pass needs a manager: it sets a price for the uses. */
  kind: z.enum(['gift_card', 'store_credit', 'pass']),
  /** For a pass: how many times it can be used, and on what. */
  uses: z.int().min(1).max(1000).nullish(),
  menuItemIds: z.array(Id).max(200).default([]),
  /** What is paid. For a card or credit, also what is on it. */
  amountFils: Fils.min(100),
  method: z.enum(['cash', 'card', 'bank_transfer']),
  guestId: Id.nullish(),
  label: Note.nullish(),
  expiresOn: IsoDate.nullish(),
  /** Card slip number or transfer reference. */
  detail: Note.nullish(),
  /** To find the code again if it is lost. Only a fingerprint of it is kept. */
  buyerPhone: z.string().trim().min(6).max(30).nullish(),
})
export type SellValueInput = z.input<typeof SellValueInput>

export const SoldValue = z.object({
  paymentId: Id,
  accountId: Id,
  /** Shown to whoever bought it. It is not stored. */
  code: z.string(),
})

export const ValueSale = z.object({
  paymentId: Id,
  takenAt: IsoDateTime,
  method: PaymentMethod,
  amountFils: z.int(),
  /** What is still on it and can be given back. */
  leftFils: z.int(),
  kind: z.enum(['gift_card', 'store_credit', 'pass']),
  codeEnd: z.string(),
  guestName: z.string().nullable(),
  by: z.string().nullable(),
})
export type ValueSale = z.infer<typeof ValueSale>

/** What a guest may pay for a gift card on the restaurant's page. */
export const GIFT_ONLINE = { minFils: 5_000, maxFils: 200_000 } as const

// Words from a stranger go out in the restaurant's name, so no web address among them.
const NoLink = (text: z.ZodString) =>
  text.refine(
    (v) => !/(https?:|www\.|\b[a-z0-9-]+\.(com|net|org|ae|io|co|link|ly|me)\b)/i.test(v),
    'no_links',
  )

export const GiftOrderInput = z.object({
  requestId: Id,
  amountFils: z.int().min(GIFT_ONLINE.minFils).max(GIFT_ONLINE.maxFils),
  buyerName: NoLink(z.string().trim().min(1).max(40)),
  buyerPhone: z.string().trim().min(6).max(30),
  friendName: NoLink(z.string().trim().min(1).max(40)),
  friendPhone: z.string().trim().min(6).max(30),
  note: NoLink(z.string().trim().max(120)).optional(),
  language: z.enum(['en', 'ar']),
})

export const GiftPage = z.object({
  venueName: z.string(),
  venueNameAr: z.string().nullable(),
  branchName: z.string(),
  branchNameAr: z.string().nullable(),
  brand: z.object({ logoFileId: Id.nullable(), color: z.string().nullable() }),
  minFils: Fils,
  maxFils: Fils,
})
export type GiftPage = z.infer<typeof GiftPage>

export const GiftOrderStatus = z.object({
  state: z.enum(['waiting', 'paid', 'failed']),
  friendName: z.string(),
  amountFils: Fils,
  /** The card's code, for the buyer for a day, in case the message does not arrive. */
  code: z.string().nullable(),
})
export type GiftOrderStatus = z.infer<typeof GiftOrderStatus>

export const GiftPageSettings = z.object({
  online: z.boolean(),
  /** Where guests buy. */
  url: z.string(),
  /** An online payment account is connected. */
  payable: z.boolean(),
  /** Text messages are connected, so a code can reach anybody. */
  canSend: z.boolean(),
})
export type GiftPageSettings = z.infer<typeof GiftPageSettings>

const GiftBranch = z.object({ branchId: Id })

export const giftPublicApi = {
  page: endpoint({
    method: 'GET',
    path: '/public/payments/gift-cards/:branchId',
    summary: 'The page where a guest buys a gift card',
    access: 'public',
    limit: { max: 120, minutes: 10 },
    params: GiftBranch,
    response: GiftPage,
  }),
  buy: endpoint({
    method: 'POST',
    path: '/public/payments/gift-cards/:branchId/orders',
    summary: 'Buy a gift card for a friend and go to pay',
    access: 'public',
    limit: { max: 20, minutes: 10 },
    secret: true,
    params: GiftBranch,
    body: GiftOrderInput,
    response: z.object({ payUrl: z.string() }),
  }),
  wallet: endpoint({
    method: 'GET',
    path: '/public/payments/gift-cards/:branchId/orders/:id/wallet',
    summary: 'A gift card for the buyer’s wallet, while the buyer may see its code',
    access: 'public',
    limit: { max: 60, minutes: 10 },
    secret: true,
    params: z.object({ branchId: Id, id: Id }),
    response: WalletLinks,
  }),
  status: endpoint({
    method: 'GET',
    path: '/public/payments/gift-cards/:branchId/orders/:id',
    summary: 'Whether my gift card is paid and on its way',
    access: 'public',
    limit: { max: 240, minutes: 10 },
    secret: true,
    params: z.object({ branchId: Id, id: Id }),
    response: GiftOrderStatus,
  }),
}

export const Denomination = z.object({
  fils: z.int().min(1).max(100_000),
  count: z.int().min(0).max(100_000),
})

export const OpenShiftInput = z.object({
  drawer: z.string().trim().min(1).max(40),
  floatFils: Fils,
})

export const CloseShiftInput = z.object({
  /** Taken out to the safe. The rest stays in the drawer for the next person. */
  toSafeFils: Fils,
  reason: z.string().trim().max(300).nullish(),
  /** Opens a shift for this person at once, with what stays in the drawer. */
  handOverTo: Id.nullish(),
  /** They have seen the tabs still open tonight and close the drawer all the same. */
  openTabsSeen: z.boolean().optional(),
})

export const DrawerInput = z.object({
  kind: CashMovementKind.exclude(['float']),
  amountFils: Fils.default(0),
  reason: Reason,
})

export const PaidBill = z.object({
  invoiceId: Id,
  checkId: Id,
  number: z.string(),
  takenAt: IsoDateTime,
  totalFils: z.int(),
  methods: z.array(PaymentMethod),
  givenBackFils: z.int(),
})
export type PaidBill = z.infer<typeof PaidBill>

export const RefundLines = z
  .array(z.object({ lineId: Id, qty: z.int().positive().nullish() }))
  .min(1)
  .nullish()

export const RefundPreview = z.object({
  totalFils: z.int(),
  parts: z.array(z.object({ paymentId: Id, method: PaymentMethod, amountFils: z.int(), tipFils: z.int() })),
})
export type RefundPreview = z.infer<typeof RefundPreview>

export const RefundView = z.object({
  invoice: ReceiptDocument,
  checkId: Id,
  /** Thousandths not yet given back, by line. */
  left: z.record(z.string(), z.int()),
  givenBackFils: z.int(),
  /** Credited in the back office and not yet handed over. */
  owedFils: z.int(),
  /** Cash of the last refund of this sale, still this cashier's to hand over. */
  handOver: z.object({ requestId: Id, cashFils: z.int() }).nullable(),
})
export type RefundView = z.infer<typeof RefundView>

export const RefundInput = z.object({
  /** Made by the till, once for each refund: sent again, nothing is given back again. */
  refundId: Id,
  lines: RefundLines,
  reason: Reason,
  /** Also give the tip back. */
  tips: z.boolean().default(false),
  /** The cashier has given the money back on the stand-alone terminal. */
  cardDone: z.boolean().default(false),
})
export type RefundInput = z.input<typeof RefundInput>

export const RefundResult = z.object({
  creditNoteId: Id.nullable(),
  totalFils: z.int(),
  cashFils: z.int(),
  /** A new card or credit code, shown once, when a gift card could not be topped up. */
  code: z.string().nullable(),
  /** The payment company did not answer: somebody has to check. */
  inDoubt: z.boolean(),
  /** A card that had run out and can be spent again, and until when. */
  cardReopened: z.object({ codeEnd: z.string(), until: IsoDate }).nullable().default(null),
})
export type RefundResult = z.infer<typeof RefundResult>

/** Money a credit note says goes back, that nobody has handed over yet. */
export const OwedRefund = z.object({
  id: Id,
  at: IsoDateTime,
  invoiceId: Id,
  invoiceNumber: z.string(),
  creditNoteId: Id,
  creditNoteNumber: z.string(),
  customer: z.string().nullable(),
  reason: z.string(),
  owedFils: z.int(),
  /** How it was paid, and so how it goes back. */
  methods: z.array(PaymentMethod),
})
export type OwedRefund = z.infer<typeof OwedRefund>

export const PayLinkState = z.enum(['open', 'part_paid', 'paid', 'expired', 'withdrawn', 'closed'])
export type PayLinkState = z.infer<typeof PayLinkState>
const PayLinkPurpose = z.enum(['check', 'deposit', 'house_account'])
const PayLinkToken = z.object({ token: z.string().min(20).max(120) })

export const CreatePayLink = z.object({
  purpose: PayLinkPurpose,
  /** The bill, the reservation or the house account. */
  referenceId: Id,
  amountFils: Fils.min(200),
  /** How long it can be paid. */
  hours: z.int().min(1).max(168),
  language: Language,
})

export const PayLink = z.object({
  id: Id,
  purpose: PayLinkPurpose,
  referenceId: Id,
  amountFils: z.int(),
  paidFils: z.int(),
  state: PayLinkState,
  url: z.string(),
  expiresAt: IsoDateTime,
  createdAt: IsoDateTime,
  createdBy: z.string().nullable(),
  /** The last digits of the phone it was sent to. */
  sentTo: z.string().nullable(),
})
export type PayLink = z.infer<typeof PayLink>

export const PayLinkPage = z.object({
  venue: z.string(),
  branch: z.string(),
  branchAr: z.string().nullable(),
  purpose: PayLinkPurpose,
  orderNumber: z.int().nullable(),
  amountFils: z.int(),
  paidFils: z.int(),
  /** What paying now would take. */
  remainingFils: z.int(),
  /** For a bill: all that is still open on it, so that a part is seen to be a part. */
  billOpenFils: z.int().nullable(),
  expiresAt: IsoDateTime,
  language: Language,
  state: PayLinkState,
  /** The guest paid and the payment company has not confirmed it yet. */
  confirming: z.boolean(),
  /** Ways of paying beside the card company, such as paying later: for a bill or a deposit. */
  otherWays: z.array(z.object({ id: z.string(), name: Words, asksPhone: z.boolean().optional() })).optional(),
  /** What the guest has just paid found no room on the bill and is on its way back. */
  returned: z.boolean().optional(),
})
export type PayLinkPage = z.infer<typeof PayLinkPage>

export const CardTip = z.object({
  paymentId: Id,
  takenAt: IsoDateTime,
  by: z.string().nullable(),
  amountFils: z.int(),
  /** Every tip on it so far. */
  tipFils: z.int(),
  invoiceNumber: z.string().nullable(),
})
export type CardTip = z.infer<typeof CardTip>

export const PaymentRow = z.object({
  id: Id,
  kind: z.enum(['payment', 'refund']),
  takenAt: IsoDateTime,
  businessDay: IsoDate,
  purpose: z.string(),
  method: PaymentMethod,
  amountFils: z.int(),
  tipFils: z.int(),
  invoiceNumber: z.string().nullable(),
  by: z.string().nullable(),
  detail: z.string().nullable(),
  settled: z.boolean(),
})
export type PaymentRow = z.infer<typeof PaymentRow>

export const Chargeback = z.object({
  id: Id,
  paymentId: Id,
  method: z.enum(['card', 'online']),
  amountFils: z.int(),
  feeFils: z.int(),
  receivedOn: IsoDate,
  /** The last day to send the card company an answer. */
  answerBy: IsoDate.nullable(),
  reason: z.string(),
  moneyTaken: z.boolean(),
  state: z.enum(['open', 'won', 'lost']),
  closedOn: IsoDate.nullable(),
  note: z.string().nullable(),
  /** Uploaded evidence, such as a photo of the terminal slip. */
  fileIds: z.array(Id),
  takenAt: IsoDateTime,
  takenBy: z.string().nullable(),
  /** The slip number of the terminal, or the payment company's reference. */
  slip: z.string().nullable(),
  invoiceNumber: z.string().nullable(),
  recordedBy: z.string(),
})
export type Chargeback = z.infer<typeof Chargeback>

export const ChargebackDetail = z.object({
  chargeback: Chargeback,
  invoice: ReceiptDocument.nullable(),
  /** What happened to the order, as this server has it. */
  order: OrderHistoryDetail.nullable(),
})
export type ChargebackDetail = z.infer<typeof ChargebackDetail>

export const ChargebackInput = z.object({
  paymentId: Id,
  amountFils: Fils.min(1),
  /** What the card company charges for the case. */
  feeFils: Fils.default(0),
  receivedOn: IsoDate,
  answerBy: IsoDate.nullish(),
  reason: Reason,
  /** The company has already taken the money back. */
  moneyTaken: z.boolean().default(true),
})
export type ChargebackInput = z.input<typeof ChargebackInput>

export const CardScheme = z.enum([
  'visa',
  'mastercard',
  'amex',
  'jaywan',
  'unionpay',
  'diners',
  'jcb',
  'discover',
  'mada',
  'other',
])
export type CardScheme = z.infer<typeof CardScheme>
/** domestic: a card issued in the UAE. */
export const CardArea = z.enum(['domestic', 'international'])
export type CardArea = z.infer<typeof CardArea>

/** What a company agreed to charge, and by when the money is due in the bank. The most precise rule counts. */
export const FeeRule = z.object({
  id: Id,
  method: z.enum(['card', 'online']),
  /** Empty: every company. Online: its short name. Card: the name payouts are recorded under. */
  provider: z.string().trim().max(80),
  scheme: CardScheme.nullable(),
  area: CardArea.nullable(),
  /** 250 is 2.5%. Without VAT. */
  rateBp: z.int().min(0).max(2000),
  fixedFils: z.int().min(0).max(10_000),
  payoutDays: z.int().min(0).max(60),
})
export type FeeRule = z.infer<typeof FeeRule>

export const FeeClaimState = z.enum(['claimed', 'recovered', 'accepted'])
export type FeeClaimState = z.infer<typeof FeeClaimState>

export const CheckedPayout = z.object({
  id: Id,
  provider: z.string(),
  method: z.enum(['card', 'online']),
  date: IsoDate,
  grossFils: z.int(),
  /** Fee without VAT, as the company kept it. */
  feeFils: z.int(),
  feeVatFils: z.int(),
  /** Without VAT, of the payments an agreed fee covers. */
  expectedFeeFils: z.int(),
  /** Payments no agreed fee covers: then nothing can be claimed for this payout. */
  notCovered: z.int(),
  /** Taken above the agreement, VAT included. */
  overFils: z.int(),
  state: FeeClaimState.nullable(),
  /** The payments behind a claim. Empty unless something was kept above the agreement. */
  lines: z.array(
    z.object({
      takenAt: IsoDateTime,
      reference: z.string().nullable(),
      invoiceNumber: z.string().nullable(),
      scheme: CardScheme.nullable(),
      amountFils: z.int(),
      agreedFeeFils: z.int(),
    }),
  ),
})
export type CheckedPayout = z.infer<typeof CheckedPayout>

/** Money that should be in the bank by now and is in no payout. */
export const LateMoney = z.object({
  id: Id,
  takenAt: IsoDateTime,
  businessDay: IsoDate,
  dueOn: IsoDate,
  method: z.enum(['card', 'online']),
  provider: z.string(),
  /** What finds it at the company: its reference or slip number. */
  reference: z.string().nullable(),
  invoiceNumber: z.string().nullable(),
  amountFils: z.int(),
})
export type LateMoney = z.infer<typeof LateMoney>

export const FeeCheckReport = z.object({
  payouts: z.array(CheckedPayout),
  late: z.array(LateMoney),
  /** The companies money has come from, to choose among when writing down a fee. */
  providers: z.array(z.string()),
})
export type FeeCheckReport = z.infer<typeof FeeCheckReport>

export const Payout = z.object({
  id: Id,
  provider: z.string(),
  method: z.enum(['card', 'online']),
  date: IsoDate,
  grossFils: z.int(),
  feeFils: z.int(),
  feeVatFils: z.int(),
  netFils: z.int(),
  payments: z.int(),
  recordedBy: z.string().nullable(),
})
export type Payout = z.infer<typeof Payout>

export const PayoutInput = z.object({
  method: z.enum(['card', 'online']),
  /** The company that paid out, as on the statement. */
  provider: z.string().trim().min(1).max(80),
  date: IsoDate,
  feeFils: Fils,
  feeVatFils: Fils,
  netFils: z.int().min(-100_000_000).max(100_000_000),
  paymentIds: z.array(Id).min(1).max(5000),
})
export type PayoutInput = z.infer<typeof PayoutInput>

const Range = z.object({ from: IsoDate, to: IsoDate })

export const BankDeposit = z.object({
  id: Id,
  businessDay: IsoDate,
  at: IsoDateTime,
  amountFils: z.int(),
  note: z.string(),
  takenBy: z.string(),
  slip: z
    .object({
      reference: z.string(),
      fileId: Id.nullable(),
      /** What the slip says was paid in, when somebody typed it. */
      bankedFils: z.int().nullable(),
      confirmedBy: z.string(),
      confirmedAt: IsoDateTime,
    })
    .nullable(),
})
export type BankDeposit = z.infer<typeof BankDeposit>

export const SubscribeInput = z.object({
  /** Made by the till, once for each sale. */
  paymentId: Id,
  planId: Id,
  guestId: Id,
  method: z.enum(['cash', 'card', 'bank_transfer']),
})
export const RenewInput = z.object({ paymentId: Id, method: z.enum(['cash', 'card', 'bank_transfer']) })

export const paymentsApi = {
  gateway: endpoint({
    method: 'GET',
    path: '/payments/gateway',
    summary: 'The online payment account',
    access: 'payments.manage',
    wholeCompany: true,
    response: GatewaySettings,
  }),
  saveGateway: endpoint({
    method: 'PUT',
    path: '/payments/gateway',
    summary: 'Connect or change the online payment account',
    access: 'payments.manage',
    wholeCompany: true,
    only: 'cloud',
    secret: true,
    body: GatewayInput,
    response: GatewaySettings,
  }),
  checkGateway: endpoint({
    method: 'POST',
    path: '/payments/gateway/check',
    summary: 'Ask the payment company whether it takes the saved keys',
    access: 'payments.manage',
    wholeCompany: true,
    only: 'cloud',
    /** Empty: the card company that is on. */
    body: z.object({ provider: GatewayProvider.optional() }).default({}),
    response: GatewayCheck,
  }),
  till: endpoint({
    method: 'GET',
    path: '/payments/till',
    summary: 'My shift, doubts and how the till works',
    access: 'payments.take',
    scope: 'branch',
    response: Till,
  }),
  saveTillSettings: endpoint({
    method: 'PUT',
    path: '/payments/till-settings',
    summary: 'Change how the till works',
    access: 'payments.shifts',
    scope: 'branch',
    body: TillSettings,
    response: TillSettings,
  }),
  check: endpoint({
    method: 'GET',
    path: '/payments/checks/:id',
    summary: 'A bill as the cashier sees it',
    access: 'payments.take',
    scope: 'branch',
    params: IdParams,
    response: PayView,
  }),
  collectAccount: endpoint({
    method: 'POST',
    path: '/payments/house-accounts/:id/collect',
    summary: 'Money a customer account brings to the till',
    access: 'payments.take',
    scope: 'branch',
    approval: true,
    params: IdParams,
    body: CollectAccountInput,
    response: Ok,
  }),
  pay: endpoint({
    method: 'POST',
    path: '/payments/checks/:id/pay',
    summary: 'Take money for a bill',
    access: 'payments.take',
    scope: 'branch',
    approval: true,
    params: IdParams,
    body: TakePayment,
    response: PayResult,
  }),
  usePass: endpoint({
    method: 'POST',
    path: '/payments/checks/:id/pass',
    summary: 'Use a prepaid pass for what it covers on a bill',
    access: 'payments.take',
    scope: 'branch',
    params: IdParams,
    body: UsePass,
    response: PassResult,
  }),
  startCard: endpoint({
    method: 'POST',
    path: '/payments/checks/:id/card',
    summary: 'Hold a part of a bill while the card terminal takes it',
    access: 'payments.take',
    scope: 'branch',
    params: IdParams,
    body: StartCardInput,
    response: AttemptResult,
  }),
  sendToTerminal: endpoint({
    method: 'POST',
    path: '/payments/attempts/:id/send',
    summary: 'Send the amount to the connected card terminal',
    access: 'payments.take',
    scope: 'branch',
    params: IdParams,
    response: AttemptResult,
  }),
  cardResult: endpoint({
    method: 'POST',
    path: '/payments/attempts/:id/result',
    summary: 'Say what the card terminal showed',
    access: 'payments.take',
    scope: 'branch',
    approval: true,
    params: IdParams,
    body: z.object({ result: z.enum(['approved', 'declined', 'unsure']), detail: Note.nullish() }),
    response: AttemptResult,
  }),
  cancelOnline: endpoint({
    method: 'POST',
    path: '/payments/attempts/:id/cancel',
    summary: "Close a guest's payment page, to take the money another way",
    access: 'payments.take',
    scope: 'branch',
    params: IdParams,
    response: AttemptResult,
  }),
  doubts: endpoint({
    method: 'GET',
    path: '/payments/doubts',
    summary: 'Payments somebody has to decide about',
    access: 'payments.take',
    scope: 'branch',
    response: z.array(Attempt),
  }),
  resolve: endpoint({
    method: 'POST',
    path: '/payments/attempts/:id/resolve',
    summary: 'Decide about a payment in doubt',
    access: 'payments.resolve',
    scope: 'branch',
    approval: true,
    params: IdParams,
    body: z.object({
      /** taken, not_taken: did the money move? apply, refund: what to do with money that is on no bill. */
      decision: z.enum(['taken', 'not_taken', 'apply', 'refund']),
      /** Why a person says "taken" for a sale the card machine never answered. */
      reason: Reason.optional(),
    }),
    response: AttemptResult,
  }),
  giftCard: endpoint({
    method: 'POST',
    path: '/payments/gift-card',
    summary: 'What is left on a gift card or store credit code',
    access: 'payments.take',
    scope: 'branch',
    body: z.object({ code: z.string().trim().min(4).max(40) }),
    response: z.object({ kind: z.enum(['gift_card', 'store_credit']), balanceFils: z.int() }),
  }),
  addReward: endpoint({
    method: 'POST',
    path: '/payments/checks/:id/reward',
    summary: 'Use points or stamps on a bill',
    access: 'payments.take',
    scope: 'branch',
    params: IdParams,
    body: z.object({ rewardId: RewardRef }),
    response: Ok,
  }),
  removeReward: endpoint({
    method: 'DELETE',
    path: '/payments/checks/:id/reward',
    summary: 'Take a reward off a bill again',
    access: 'payments.take',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
  takeDeposit: endpoint({
    method: 'POST',
    path: '/payments/deposits',
    summary: 'Take a deposit before a visit',
    access: 'payments.take',
    scope: 'branch',
    body: z.object({
      paymentId: Id,
      method: z.enum(['cash', 'card', 'bank_transfer']),
      amountFils: Fils.min(1),
      /** Who it is from and for what, as it should be found again. */
      detail: z.string().trim().min(2).max(120),
      reservationId: Id.nullish(),
      guestId: Id.nullish(),
    }),
    response: Ok,
  }),
  deposits: endpoint({
    method: 'GET',
    path: '/payments/deposits',
    summary: 'Deposits not yet used',
    access: 'payments.take',
    scope: 'branch',
    response: z.array(Deposit),
  }),
  refundDeposit: endpoint({
    method: 'POST',
    path: '/payments/deposits/:id/refund',
    summary: 'Give a deposit back',
    access: 'payments.refund',
    scope: 'branch',
    approval: true,
    params: IdParams,
    body: z.object({ refundId: Id, reason: Reason, cardDone: z.boolean().default(false) }),
    response: Ok,
  }),
  answerDeposit: endpoint({
    method: 'POST',
    path: '/payments/orders/:id/deposit-answer',
    summary: 'Say what happens to the deposit held for an order',
    access: 'payments.take',
    scope: 'branch',
    params: IdParams,
    body: z.object({
      /** False sets the deposit aside: the bill is paid without it. */
      useOnBill: z.boolean(),
      choice: DepositChoiceKind,
      reason: Reason,
    }),
    response: Ok,
  }),
  giftPage: endpoint({
    method: 'GET',
    path: '/payments/gift-page',
    summary: 'Whether guests can buy gift cards online',
    access: 'payments.manage',
    scope: 'branch',
    response: GiftPageSettings,
  }),
  saveGiftPage: endpoint({
    method: 'PUT',
    path: '/payments/gift-page',
    summary: 'Open or close the gift card page',
    access: 'payments.manage',
    scope: 'branch',
    body: z.object({ online: z.boolean() }),
    response: GiftPageSettings,
  }),
  subscribe: endpoint({
    method: 'POST',
    path: '/payments/subscriptions',
    summary: 'Sell the first month of a coffee or meal plan',
    access: 'payments.take',
    scope: 'branch',
    approval: true,
    secret: true,
    body: SubscribeInput,
    response: z.object({ subscriptionId: Id, code: z.string() }),
  }),
  renewSubscription: endpoint({
    method: 'POST',
    path: '/payments/subscriptions/:id/renew',
    summary: 'Take the money for the next month',
    access: 'payments.take',
    scope: 'branch',
    approval: true,
    secret: true,
    params: IdParams,
    body: RenewInput,
    response: z.object({ code: z.string() }),
  }),
  sellValue: endpoint({
    method: 'POST',
    path: '/payments/value-sales',
    summary: 'Sell a gift card or put paid credit on a guest. The code is shown to the buyer',
    access: 'payments.take',
    scope: 'branch',
    approval: true,
    secret: true,
    body: SellValueInput,
    response: SoldValue,
  }),
  printValueSale: endpoint({
    method: 'POST',
    path: '/payments/value-sales/:id/receipt',
    summary: 'A receipt for a card, pass or credit sale on the receipt printer',
    access: 'payments.take',
    scope: 'branch',
    secret: true,
    params: z.object({ id: Id }),
    body: z.object({ tillId: Id.nullish() }),
    response: z.object({ jobIds: z.array(Id) }),
  }),
  findValueSales: endpoint({
    method: 'POST',
    path: '/payments/value-sales/find',
    summary: 'What was sold to the buyer with this phone number, without the codes',
    access: 'payments.take',
    scope: 'branch',
    body: z.object({ phone: z.string().trim().min(6).max(30) }),
    response: z.array(ValueSale),
  }),
  showCode: endpoint({
    method: 'POST',
    path: '/payments/value-sales/:id/code',
    summary: 'Show a lost code again to its buyer. Takes a manager',
    access: 'payments.take',
    approval: true,
    secret: true,
    scope: 'branch',
    params: IdParams,
    body: z.object({ phone: z.string().trim().min(6).max(30) }),
    response: z.object({ code: z.string() }),
  }),
  valueSales: endpoint({
    method: 'GET',
    path: '/payments/value-sales',
    summary: 'Gift cards and credit sold here lately',
    access: 'payments.take',
    scope: 'branch',
    response: z.array(ValueSale),
  }),
  refundValue: endpoint({
    method: 'POST',
    path: '/payments/value-sales/:id/refund',
    summary: 'Give back the money for what is still on a sold card',
    access: 'payments.refund',
    scope: 'branch',
    approval: true,
    params: IdParams,
    body: z.object({ refundId: Id, reason: Reason, cardDone: z.boolean().default(false) }),
    response: Ok,
  }),
  openShift: endpoint({
    method: 'POST',
    path: '/payments/shifts',
    summary: 'Open my shift',
    access: 'payments.take',
    scope: 'branch',
    body: OpenShiftInput,
    response: ShiftSummary,
  }),
  countShift: endpoint({
    method: 'POST',
    path: '/payments/shifts/:id/count',
    summary: 'Count the drawer, without seeing what should be in it',
    access: 'payments.take',
    scope: 'branch',
    params: IdParams,
    body: z.object({
      notes: z.array(Denomination).min(1).max(20),
      foreign: z.array(ForeignSum).max(9).default([]),
    }),
    response: z.object({
      /** Dirhams counted. */
      countedFils: z.int(),
      /** The foreign notes counted, at their value. */
      foreignCountedFils: z.int(),
      differenceFils: z.int(),
      needsReason: z.boolean(),
      /** Who may take the drawer over: people who take money in this branch. */
      mayTakeOver: z.array(z.object({ id: Id, name: z.string() })),
    }),
  }),
  closeShift: endpoint({
    method: 'POST',
    path: '/payments/shifts/:id/close',
    summary: 'Close a counted shift',
    access: 'payments.take',
    scope: 'branch',
    params: IdParams,
    body: CloseShiftInput,
    response: ShiftSummary,
  }),
  drawer: endpoint({
    method: 'POST',
    path: '/payments/drawer',
    summary: 'Open the drawer without a sale, or pay money in or out',
    access: 'payments.drawer',
    scope: 'branch',
    approval: true,
    body: DrawerInput,
    response: Ok,
  }),
  shifts: endpoint({
    method: 'GET',
    path: '/payments/shifts',
    summary: 'Shifts and their cash differences',
    access: 'payments.view',
    scope: 'branch',
    query: Range,
    response: z.array(ShiftSummary),
  }),
  bankDeposits: endpoint({
    method: 'GET',
    path: '/payments/bank-deposits',
    summary: 'Cash taken to the bank, and whether its slip has come back',
    access: 'payments.view',
    scope: 'branch',
    query: Range,
    response: z.array(BankDeposit),
  }),
  confirmDeposit: endpoint({
    method: 'POST',
    path: '/payments/bank-deposits/:id/confirm',
    summary: 'The bank has the money: its slip number and picture',
    access: 'payments.settle',
    scope: 'branch',
    params: IdParams,
    body: z.object({
      reference: z.string().trim().min(1).max(60),
      slipFileId: Id.nullish(),
      bankedFils: z.int().min(0).max(100_000_000_000).nullish(),
    }),
    response: Ok,
  }),
  shiftReport: endpoint({
    method: 'GET',
    path: '/payments/shifts/:id/report',
    summary: 'X report of an open shift, Z report of a closed one',
    access: 'payments.view',
    scope: 'branch',
    approval: true,
    params: IdParams,
    response: ShiftReport,
  }),
  printReport: endpoint({
    method: 'POST',
    path: '/payments/report-print',
    summary: 'Put an X, Z or day report on the receipt printer',
    access: 'payments.view',
    scope: 'branch',
    approval: true,
    body: z.union([z.object({ shiftId: Id }), z.object({ day: IsoDate })]),
    response: z.object({ jobIds: z.array(Id) }),
  }),
  dayReport: endpoint({
    method: 'GET',
    path: '/payments/days/:day',
    summary: 'The money of one trading day',
    access: 'payments.view',
    scope: 'branch',
    params: z.object({ day: IsoDate }),
    response: DayReport,
  }),
  list: endpoint({
    method: 'GET',
    path: '/payments/list',
    summary: 'Every payment and refund',
    access: 'payments.view',
    scope: 'branch',
    query: Range.extend({ method: PaymentMethod.optional(), unsettled: z.coerce.boolean().optional() }),
    response: z.array(PaymentRow),
  }),
  sales: endpoint({
    method: 'GET',
    path: '/payments/sales',
    summary: 'Paid bills, to print again or give money back',
    access: 'payments.take',
    scope: 'branch',
    query: Page.extend({ search: z.string().trim().max(40).optional() }),
    response: paged(PaidBill),
  }),
  receipt: endpoint({
    method: 'GET',
    path: '/payments/receipts/:id',
    summary: 'A tax invoice as it is printed',
    access: 'payments.take',
    scope: 'branch',
    params: IdParams,
    response: ReceiptDocument,
  }),
  printed: endpoint({
    method: 'POST',
    path: '/payments/receipts/:id/printed',
    summary: 'Note that a receipt was printed',
    access: 'payments.take',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
  refundView: endpoint({
    method: 'GET',
    path: '/payments/invoices/:id',
    summary: 'A paid bill, and what can still be given back',
    access: 'payments.take',
    scope: 'branch',
    params: IdParams,
    response: RefundView,
  }),
  creditInvoice: endpoint({
    method: 'POST',
    path: '/payments/invoices/:id/credit',
    summary: 'A credit note away from the till: the money is owed until it is handed over',
    access: 'tax.issue_credit_notes',
    scope: 'branch',
    params: IdParams,
    body: z.object({ refundId: Id, lines: RefundLines, reason: Reason }),
    response: z.object({ creditNoteId: Id, number: z.string(), owedFils: z.int() }),
  }),
  owedRefunds: endpoint({
    method: 'GET',
    path: '/payments/owed-refunds',
    summary: 'Money still to be given back to customers',
    access: 'payments.view',
    scope: 'branch',
    response: z.array(OwedRefund),
  }),
  giveOwed: endpoint({
    method: 'POST',
    path: '/payments/owed-refunds/:id/give',
    summary: 'Hand over money that is owed',
    access: 'payments.refund',
    scope: 'branch',
    secret: true,
    params: IdParams,
    body: z.object({ cardDone: z.boolean().default(false) }),
    response: RefundResult,
  }),
  refundPreview: endpoint({
    method: 'POST',
    path: '/payments/invoices/:id/refund-preview',
    summary: 'What a refund would give back, and how',
    access: 'payments.take',
    scope: 'branch',
    params: IdParams,
    body: z.object({ lines: RefundLines, tips: z.boolean().default(false) }),
    response: RefundPreview,
  }),
  refund: endpoint({
    method: 'POST',
    path: '/payments/invoices/:id/refund',
    summary: 'Give money back, with a credit note',
    access: 'payments.refund',
    scope: 'branch',
    approval: true,
    secret: true,
    params: IdParams,
    body: RefundInput,
    response: RefundResult,
  }),
  reopen: endpoint({
    method: 'POST',
    path: '/payments/invoices/:id/reopen',
    summary: 'Open a closed bill again to correct it: a credit note now, a new invoice when it is closed',
    access: 'payments.reopen',
    scope: 'branch',
    approval: true,
    params: IdParams,
    body: z.object({ reason: Reason }),
    response: z.object({ checkId: Id, orderId: Id }),
  }),
  giveBackExcess: endpoint({
    method: 'POST',
    path: '/payments/checks/:id/give-back',
    summary: 'Give back what a corrected bill no longer needs, the way it was paid',
    access: 'payments.refund',
    scope: 'branch',
    approval: true,
    secret: true,
    params: IdParams,
    body: z.object({ refundId: Id, cardDone: z.boolean().default(false) }),
    response: RefundResult.extend({ invoiceId: Id.nullable() }),
  }),
  settleReopened: endpoint({
    method: 'POST',
    path: '/payments/checks/:id/settle',
    summary: 'Close a corrected bill on which nothing is owed either way',
    access: 'payments.take',
    scope: 'branch',
    params: IdParams,
    response: z.object({ invoiceId: Id.nullable() }),
  }),
  chargebacks: endpoint({
    method: 'GET',
    path: '/payments/chargebacks',
    summary: 'Money card companies have taken back',
    access: 'payments.chargebacks',
    scope: 'branch',
    response: z.array(Chargeback),
  }),
  chargeback: endpoint({
    method: 'GET',
    path: '/payments/chargebacks/:id',
    summary: 'One case with its evidence: the receipt, the order and the slip',
    access: 'payments.chargebacks',
    scope: 'branch',
    params: IdParams,
    response: ChargebackDetail,
  }),
  recordChargeback: endpoint({
    method: 'POST',
    path: '/payments/chargebacks/:id',
    summary: 'Write down that money is being taken back',
    access: 'payments.chargebacks',
    scope: 'branch',
    only: 'cloud',
    params: IdParams,
    body: ChargebackInput,
    response: Ok,
  }),
  chargebackEvidence: endpoint({
    method: 'PUT',
    path: '/payments/chargebacks/:id/evidence',
    summary: 'Add papers and a note to a case',
    access: 'payments.chargebacks',
    scope: 'branch',
    only: 'cloud',
    params: IdParams,
    body: z.object({ fileIds: z.array(Id).max(20), note: z.string().trim().max(2_000).nullish() }),
    response: Ok,
  }),
  closeChargeback: endpoint({
    method: 'POST',
    path: '/payments/chargebacks/:id/outcome',
    summary: 'Say whether the case was won or lost',
    access: 'payments.chargebacks',
    scope: 'branch',
    only: 'cloud',
    params: IdParams,
    body: z.object({ result: z.enum(['won', 'lost']) }),
    response: Ok,
  }),
  payLinks: endpoint({
    method: 'GET',
    path: '/payments/links',
    summary: 'The payment links of one bill, booking or account',
    access: 'payments.take',
    scope: 'branch',
    query: z.object({ referenceId: Id }),
    response: z.array(PayLink),
  }),
  createPayLink: endpoint({
    method: 'POST',
    path: '/payments/links/:id',
    summary: 'Make a link to pay a bill, a deposit or a house account',
    access: 'payments.take',
    scope: 'branch',
    params: IdParams,
    body: CreatePayLink,
    response: Ok,
  }),
  sendPayLink: endpoint({
    method: 'POST',
    path: '/payments/links/:id/send',
    summary: 'Send a payment link to a phone',
    access: 'payments.take',
    scope: 'branch',
    params: IdParams,
    body: z.object({ phone: Phone }),
    response: Ok,
  }),
  withdrawPayLink: endpoint({
    method: 'POST',
    path: '/payments/links/:id/withdraw',
    summary: 'Stop a payment link',
    access: 'payments.take',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
  publicPayLink: endpoint({
    method: 'GET',
    path: '/public/pay-links/:token',
    summary: 'What a payment link asks for',
    access: 'public',
    limit: { max: 240, minutes: 10 },
    params: PayLinkToken,
    query: z.object({ payment: Id.optional() }),
    response: PayLinkPage,
  }),
  publicPayLinkPay: endpoint({
    method: 'POST',
    path: '/public/pay-links/:token/pay',
    summary: 'Pay what a link asks for',
    access: 'public',
    limit: { max: 30, minutes: 10 },
    params: PayLinkToken,
    body: z.object({
      language: Language,
      /** One of the other ways the page offers. Without it, the card. */
      provider: z.string().max(30).optional(),
      /** For a way that needs the guest's mobile number. */
      phone: z.string().max(30).optional(),
    }),
    response: z.object({ payUrl: z.string() }),
  }),
  cardTips: endpoint({
    method: 'GET',
    path: '/payments/card-tips',
    summary: "Today's card payments that a tip from the slip can still be added to",
    access: 'payments.take',
    scope: 'branch',
    response: z.array(CardTip),
  }),
  addCardTip: endpoint({
    method: 'POST',
    path: '/payments/card-tips/:id',
    summary: 'Add the tip written on the slip',
    access: 'payments.take',
    scope: 'branch',
    params: IdParams,
    body: z.object({
      /** Made by the till, once: sent again, nothing more is added. */
      adjustId: Id,
      tipFils: Fils.min(1),
    }),
    response: Ok,
  }),
  settlements: endpoint({
    method: 'GET',
    path: '/payments/settlements',
    summary: 'Payouts from card and online companies',
    access: 'payments.settle',
    wholeCompany: true,
    response: z.array(Payout),
  }),
  unsettled: endpoint({
    method: 'GET',
    path: '/payments/unsettled',
    summary: 'Card and online money not yet paid out',
    access: 'payments.settle',
    wholeCompany: true,
    query: z.object({ method: z.enum(['card', 'online']), until: IsoDate }),
    response: z.array(PaymentRow),
  }),
  recordSettlement: endpoint({
    method: 'POST',
    path: '/payments/settlements/:id',
    summary: 'Record a payout that reached the bank',
    access: 'payments.settle',
    wholeCompany: true,
    only: 'cloud',
    params: IdParams,
    body: PayoutInput,
    response: Ok,
  }),
  feeRules: endpoint({
    method: 'GET',
    path: '/payments/fee-rules',
    summary: 'The fees agreed with payment companies',
    access: 'payments.settle',
    wholeCompany: true,
    response: z.array(FeeRule),
  }),
  saveFeeRule: endpoint({
    method: 'PUT',
    path: '/payments/fee-rules/:id',
    summary: 'Write down an agreed fee',
    access: 'payments.settle',
    wholeCompany: true,
    only: 'cloud',
    params: IdParams,
    body: FeeRule.omit({ id: true }),
    response: Ok,
  }),
  removeFeeRule: endpoint({
    method: 'DELETE',
    path: '/payments/fee-rules/:id',
    summary: 'Remove an agreed fee',
    access: 'payments.settle',
    wholeCompany: true,
    only: 'cloud',
    params: IdParams,
    response: Ok,
  }),
  feeCheck: endpoint({
    method: 'GET',
    path: '/payments/fee-check',
    summary: 'Payouts against the agreed fees, and money that has not arrived',
    access: 'payments.settle',
    wholeCompany: true,
    response: FeeCheckReport,
  }),
  saveFeeClaim: endpoint({
    method: 'PUT',
    path: '/payments/fee-check/:id',
    summary: 'Record what became of a payout that kept too much',
    access: 'payments.settle',
    wholeCompany: true,
    only: 'cloud',
    params: IdParams,
    body: z.object({ state: FeeClaimState }),
    response: Ok,
  }),
}
