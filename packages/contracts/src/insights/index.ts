import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Channel, Id, IdParams, IsoDate, IsoDateTime, Ok } from '../shared/fields.ts'

/** Public contract of the insights module: endpoints, schemas and types. */

export const REPORT_KINDS = [
  'days',
  'hours',
  'weekdays',
  'items',
  'sections',
  'brands',
  'channels',
  'staff',
  'tables',
  'methods',
  'tax',
  'voids',
  'discounts',
  'refunds',
  'profit_dishes',
  'profit_channels',
  'prime',
  'custom',
  'branches',
] as const
export const ReportKind = z.enum(REPORT_KINDS)
export type ReportKind = z.infer<typeof ReportKind>

/**
 * What a period is set beside. ramadan: the same days of the Ramadan before. holiday: the days around the same public
 * holiday a year before.
 */
export const COMPARE_WITH = ['none', 'week', 'month', 'year', 'ramadan', 'holiday'] as const
export const CompareWith = z.enum(COMPARE_WITH)
export type CompareWith = z.infer<typeof CompareWith>

/** Food and drinks are ranked apart. */
export const DishGroup = z.enum(['food', 'drinks'])
export type DishGroup = z.infer<typeof DishGroup>

/** What a report of one's own can be grouped by. */
export const CUSTOM_GROUPS = [
  'day',
  'weekday',
  'hour',
  'channel',
  'table',
  'staff',
  'branch',
  'dish',
  'section',
] as const
export type CustomGroup = (typeof CUSTOM_GROUPS)[number]

/** The columns each grouping has. Money about a bill cannot be split over its dishes, and the other way round. */
export const CUSTOM_COLUMNS = {
  bills: ['bills', 'covers', 'net', 'service', 'fee', 'vat', 'rounding', 'total', 'average'],
  dishes: ['qty', 'discount', 'profit_after_cost', 'net'],
} as const
export const customColumns = (by: CustomGroup) =>
  CUSTOM_COLUMNS[by === 'dish' || by === 'section' ? 'dishes' : 'bills']

export const InsightQuery = z.object({
  /** For a report of one's own: the grouping, the columns wanted, comma between, and the one channel counted. */
  by: z.enum(CUSTOM_GROUPS).optional(),
  show: z.string().max(200).optional(),
  channel: Channel.optional(),
  from: IsoDate,
  to: IsoDate,
  /** Leave out for every branch the person may see. */
  branchId: Id.optional(),
  compare: CompareWith.default('none'),
  group: DishGroup.optional(),
  /** Only what was billed in this hour of the day, for the reports about dishes. */
  hour: z.coerce.number().int().min(0).max(23).optional(),
})
export type InsightQuery = z.infer<typeof InsightQuery>

const SALE_WHY = ['bills', 'covers', 'net', 'service', 'fee', 'vat', 'rounding', 'total', 'discount']
const DISH_WHY = ['qty', 'discount', 'net', 'cost', 'profit_after_cost']

/**
 * The columns of a report whose figures open into the bills behind them. Lists of single events are already that, and
 * what comes from the books opens in the books.
 */
export function whyColumns(report: ReportKind, by?: CustomGroup): readonly string[] {
  switch (report) {
    case 'days':
    case 'hours':
    case 'weekdays':
    case 'channels':
    case 'tables':
    case 'staff':
    case 'branches':
      return SALE_WHY
    case 'items':
    case 'sections':
    case 'brands':
      return DISH_WHY
    case 'profit_dishes':
    case 'profit_channels':
      return ['qty', 'net', 'cost']
    case 'methods':
      return ['payments', 'amount', 'tips']
    case 'tax':
      return ['net', 'vat']
    case 'custom':
      return by === 'dish' || by === 'section' ? DISH_WHY : SALE_WHY
    default:
      return []
  }
}

export const InsightColumn = z.object({
  key: z.string(),
  kind: z.enum(['money', 'count', 'qty', 'percent', 'text', 'time']),
})
export type InsightColumn = z.infer<typeof InsightColumn>

const Cell = z.union([z.number(), z.string(), z.null()])

export const WhyQuery = InsightQuery.omit({ compare: true, show: true }).extend({
  report: ReportKind,
  /** The row of the report. Leave out for its total. */
  key: z.string().max(300).optional(),
  column: z.string().max(30),
})
export type WhyQuery = z.infer<typeof WhyQuery>

export const WhyAnswer = z.object({
  kind: z.enum(['money', 'count', 'qty']),
  /** The figure, as the report shows it. The bills below and the rest add up to exactly this. */
  value: z.int(),
  /** How many bills make it up. */
  bills: z.int(),
  rows: z.array(
    z.object({
      /** Opens the bill. Null for money given back, which has no bill of its own here. */
      saleId: Id.nullable(),
      number: z.string().nullable(),
      creditNote: z.boolean(),
      at: IsoDateTime,
      channel: z.string().nullable(),
      table: z.string().nullable(),
      value: z.int(),
    }),
  ),
  /** The bills not listed, and what they add up to. */
  restCount: z.int(),
  restValue: z.int(),
})
export type WhyAnswer = z.infer<typeof WhyAnswer>

export const WhyBill = z.object({
  number: z.string(),
  creditNote: z.boolean(),
  at: IsoDateTime,
  lines: z.array(
    z.object({ name: z.string(), nameAr: z.string().nullable(), qty: z.int(), netFils: z.int() }),
  ),
  netFils: z.int(),
  serviceChargeFils: z.int(),
  municipalityFeeFils: z.int(),
  vatFils: z.int(),
  totalFils: z.int(),
})
export type WhyBill = z.infer<typeof WhyBill>

export const InsightRow = z.object({
  key: z.string(),
  /** A name as it is written, such as a dish or a person. */
  name: z.string().nullable(),
  nameAr: z.string().nullable(),
  /** A value the screen translates instead, such as a channel or a payment method. */
  code: z.string().nullable(),
  values: z.array(Cell),
  /** The same figures of the period compared with. Empty when that period had none for this row. */
  previous: z.array(Cell).nullable(),
})
export type InsightRow = z.infer<typeof InsightRow>

export const InsightReport = z.object({
  report: ReportKind,
  range: z.object({ from: IsoDate, to: IsoDate }),
  previousRange: z.object({ from: IsoDate, to: IsoDate }).nullable(),
  columns: z.array(InsightColumn),
  rows: z.array(InsightRow),
  totals: z.array(Cell),
  previousTotals: z.array(Cell).nullable(),
  /** True when costs are missing for some of what was sold, so profit looks better than it is. */
  costIncomplete: z.boolean(),
})
export type InsightReport = z.infer<typeof InsightReport>

export const ALERT_KINDS = [
  'high_voids',
  'void_after_bill',
  'reprints',
  'discount_cluster',
  'guest_cluster',
  'cash_short',
  'late_orders',
  'below_cost',
  'price_rise',
  'low_stock',
  'device_offline',
  'server_offline',
  'open_remarks',
] as const
export const AlertKind = z.enum(ALERT_KINDS)
export type AlertKind = z.infer<typeof AlertKind>

export const AlertRule = z.object({
  kind: AlertKind,
  enabled: z.boolean(),
  /** Fils, a count, minutes or basis points, as the kind needs. Null: this kind has no threshold. */
  threshold: z.int().min(0).nullable(),
  /** Null: everyone who may receive alerts. */
  userId: Id.nullable(),
})
export type AlertRule = z.infer<typeof AlertRule>

export const InsightAlertSettings = z.object({
  rules: z.array(AlertRule),
  people: z.array(z.object({ id: Id, name: z.string(), nameAr: z.string().nullable() })),
})

/** What selling costs beyond the ingredients, for profit per dish and channel. Each in basis points of what was paid. */
export const InsightFees = z.object({
  /** Commission of delivery apps on their orders. */
  aggregatorBp: z.int().min(0).max(10_000),
  /** What the card and online payment companies keep. */
  cardBp: z.int().min(0).max(2_000),
})
export type InsightFees = z.infer<typeof InsightFees>

export const AttentionItem = z.object({
  kind: AlertKind,
  severity: z.enum(['info', 'warning', 'critical']),
  /** Numbers and names for the sentence. */
  params: z.record(z.string(), z.union([z.string(), z.number()])),
  /** Where it is solved. */
  link: z.string(),
})
export type AttentionItem = z.infer<typeof AttentionItem>

export const BestSeller = z.object({
  key: z.string(),
  name: z.string(),
  nameAr: z.string().nullable(),
  qty: z.int(),
  netFils: z.int(),
})
export type BestSeller = z.infer<typeof BestSeller>

export const CHANGE_NOTE_KINDS = ['menu', 'hours', 'staff', 'other'] as const

export const ChangeNoteInput = z.object({
  kind: z.enum(CHANGE_NOTE_KINDS),
  title: z.string().trim().min(2).max(120),
  /** The first day things were different. */
  day: IsoDate,
  /** Null: every branch. */
  branchId: Id.nullable(),
})
export type ChangeNoteInput = z.infer<typeof ChangeNoteInput>

export const Verdict = z.enum(['up', 'down', 'same', 'unclear'])
export const UnclearBecause = z.enum(['few_days', 'noisy', 'nothing_before', 'few_sales'])

/** One change to the business and what the figures did after it. */
export const ChangeReview = z.object({
  id: z.string(),
  day: IsoDate,
  kind: z.enum(['price', 'prices', 'joined', 'left', ...CHANGE_NOTE_KINDS]),
  /** The dish, the person or what was noted. */
  name: z.string(),
  nameAr: z.string().nullable(),
  branchId: Id.nullable(),
  fromFils: z.int().nullable(),
  toFils: z.int().nullable(),
  /** How many dishes, for many prices changed at once. */
  count: z.int(),
  /** Set for a change noted by hand, which can be taken off the list. */
  noteId: Id.nullable(),
  /** The day it can be judged: 30 days after. */
  judgedOn: IsoDate,
  /** Null until then. */
  result: z
    .object({
      /** What was compared, per trading day. */
      measure: z.enum(['dish_money', 'dish_sales', 'sales']),
      verdict: Verdict,
      because: UnclearBecause.nullable(),
      beforePerDayFils: z.int(),
      afterPerDayFils: z.int(),
      changeBp: z.int().nullable(),
      /** Portions a day, in thousandths, for a dish. */
      beforeQty: z.int().nullable(),
      afterQty: z.int().nullable(),
      /** What was taken out of the change: how the other branches, or the other dishes, moved meanwhile. */
      against: z.enum(['other_branches', 'other_dishes', 'nothing']),
      againstBp: z.int(),
      /** Other changes in the same weeks, which may share the credit or the blame. */
      others: z.int(),
    })
    .nullable(),
})
export type ChangeReview = z.infer<typeof ChangeReview>

export const PriceTrialInput = z.object({
  itemId: Id,
  branchId: Id,
  /** The price to try, with VAT, as on the menu. */
  priceFils: z.int().min(1).max(100_000_000),
})
export type PriceTrialInput = z.infer<typeof PriceTrialInput>

const TrialSide = z.object({
  /** Trading days counted. */
  days: z.int(),
  /** Portions of the dish, in thousandths. */
  qty: z.int(),
  /** Bills and guests of the branch in those days. */
  bills: z.int(),
  guests: z.int(),
  /** Portions in every hundred bills, in thousandths: did people stop ordering it? */
  qtyPer100Bills: z.int(),
  /** The dish's money a trading day: after ingredients when their cost is known, else its sales before VAT. */
  perDayFils: z.int(),
})

export const PriceTrial = z.object({
  id: Id,
  itemId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  branchId: Id,
  oldFils: z.int(),
  newFils: z.int(),
  startsOn: IsoDate,
  endsOn: IsoDate,
  state: z.enum(['waiting', 'running', 'ended', 'stopped', 'kept']),
  /** The four weeks before, and the days of the trial so far. */
  before: TrialSide,
  during: TrialSide,
  /** Whether the money is after ingredients, or only sales. */
  afterCost: z.boolean(),
  /** The answer, once the two weeks are over. */
  answer: z
    .object({
      verdict: Verdict,
      because: UnclearBecause.nullable(),
      changeBp: z.int().nullable(),
      against: z.enum(['other_branches', 'other_dishes']),
      againstBp: z.int(),
    })
    .nullable(),
})
export type PriceTrial = z.infer<typeof PriceTrial>

export const SeatsAnswer = z.object({
  from: IsoDate,
  to: IsoDate,
  /** Trading days of the branch in the period. */
  days: z.int(),
  seats: z.int(),
  tables: z.array(
    z.object({
      id: Id,
      name: z.string(),
      areaId: Id,
      seats: z.int(),
      bills: z.int(),
      guests: z.int(),
      netFils: z.int(),
      perSeatDayFils: z.int(),
      /** Earns under half of what a usual table here does a seat, over enough days to say. */
      weak: z.boolean(),
    }),
  ),
  areas: z.array(
    z.object({
      id: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      seats: z.int(),
      netFils: z.int(),
      perSeatDayFils: z.int(),
    }),
  ),
  /** What a seat brought in one hour of one day of the week (1 Monday to 7), by when the bill was paid. */
  slots: z.array(z.object({ weekday: z.int(), hour: z.int(), perSeatFils: z.int() })),
  /** Sales of all bills on tables, which the tables add up to, and of bills whose table is gone. */
  onTablesFils: z.int(),
  unknownTableFils: z.int(),
})
export type SeatsAnswer = z.infer<typeof SeatsAnswer>

export const TOWN_KINDS = ['match', 'concert', 'school_holiday', 'long_weekend', 'other'] as const
export type TownKind = (typeof TOWN_KINDS)[number]

export const TownEventInput = z.object({
  kind: z.enum(TOWN_KINDS),
  title: z.string().trim().min(2).max(80),
  from: IsoDate,
  to: IsoDate,
  /** Null: every branch. */
  branchId: Id.nullable(),
})
export type TownEventInput = z.infer<typeof TownEventInput>

/** Rows of a sheet as they are written: the server reads the dates and says which row is wrong. */
export const TownImport = z.object({
  rows: z
    .array(
      z.object({
        title: z.string().max(200),
        from: z.string().max(40),
        to: z.string().max(40).optional(),
        kind: z.string().max(60).optional(),
      }),
    )
    .min(1)
    .max(500),
})
export type TownImport = z.infer<typeof TownImport>

export const TownEvent = TownEventInput.extend({
  id: Id,
  /** What it did before (coming events) or what it did (past ones), against an ordinary day. */
  effect: z.object({ liftBp: z.int(), days: z.int(), from: z.enum(['same', 'kind']) }).nullable(),
})
export type TownEvent = z.infer<typeof TownEvent>

export const NeighbourPriceInput = z.object({
  branchId: Id,
  itemId: Id,
  /** The place, as people there call it. */
  place: z.string().trim().min(2).max(60),
  /** As on their menu, with VAT. */
  priceFils: z.int().min(1).max(100_000_000),
  seenOn: IsoDate,
})
export type NeighbourPriceInput = z.infer<typeof NeighbourPriceInput>

export const NeighbourDish = z.object({
  itemId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  /** What a guest pays here, with VAT. Null when the dish is not on sale here now. */
  oursFils: z.int().nullable(),
  /** The middle price of the neighbours, the newest of each place. */
  middleFils: z.int(),
  /** Ours over the middle, in basis points: above zero, we are dearer. */
  overBp: z.int().nullable(),
  places: z.array(
    z.object({
      id: Id,
      place: z.string(),
      priceFils: z.int(),
      seenOn: IsoDate,
      /** Noted more than half a year ago. */
      old: z.boolean(),
    }),
  ),
})
export type NeighbourDish = z.infer<typeof NeighbourDish>

export const TODAY_KINDS = [
  'raise_price',
  'take_off',
  'collect',
  'send_home',
  'sold_out',
  'cash_short',
] as const

/** One thing worth an owner's time this morning, with what is behind it in money. */
export const TodayThing = z.object({
  /** Names this thing today, so that it can be put off until tomorrow. */
  key: z.string(),
  kind: z.enum(TODAY_KINDS),
  /** What is at stake. Each kind says over what time, in its sentence. */
  worthFils: z.int(),
  /** Numbers and names for the sentence. */
  params: z.record(z.string(), z.union([z.string(), z.number()])),
  /** Where it is done. */
  link: z.string(),
  /** Set for a price or a dish the button changes at once. */
  menuItemId: Id.nullable(),
  /** The new price of a price rise. */
  priceFils: z.int().nullable(),
})
export type TodayThing = z.infer<typeof TodayThing>

export const TodayThree = z.object({
  things: z.array(TodayThing).max(3),
  /** How many more are worth something, beyond the three. */
  more: z.int(),
})
export type TodayThree = z.infer<typeof TodayThree>

export const OwnerHome = z.object({
  businessDay: IsoDate,
  /** Sales without VAT and charges, after refunds. */
  salesFils: z.int(),
  orders: z.int(),
  /** The same weekday last week, up to this time of day. */
  lastWeek: z.object({ salesFils: z.int(), orders: z.int() }),
  /** What the whole day a week ago ended at. */
  lastWeekDayFils: z.int(),
  /** Null when the person may not see profit, or on a venue's own server, where the books are not kept. */
  profit: z
    .object({
      /** So far: sales and ingredients as they are, wages and other costs only up to this time of day. */
      netFils: z.int(),
      staffEstimated: z.boolean(),
      /** How much of a usual trading day has passed. 10000 is all of it. */
      dayShareBp: z.int(),
      /** What netFils is made of: sales less the four costs. */
      salesFils: z.int(),
      foodFils: z.int(),
      /** Some of what was sold has no recipe or no price, so the ingredients are more than shown. */
      foodEstimated: z.boolean(),
      wagesFils: z.int(),
      /** From who is clocked in, or else from the books: the last payroll, spread over the days. */
      wagesFrom: z.enum(['clock', 'books']),
      /** Rent and other running costs of the day, as far as the day has gone. */
      fixedFils: z.int(),
      /** Card and delivery-app fees: by the rates entered, else what the books hold. */
      feesFils: z.int(),
      feesEstimated: z.boolean(),
      /** Cash short of what the drawers should hold; below zero, cash over. */
      cashFils: z.int(),
      /** The sales that cover the whole day's wages and running costs. Null before anything is sold at a margin. */
      /** The sales that cover the day's whole wages and running costs, and when: the break-even clock. */
      breakEven: z
        .object({
          salesFils: z.int(),
          reachedAt: z.string().nullable(),
          /** When it should be reached, from the same day of the week before. Null: not known, or not on such a day. */
          expectedAt: z.string().nullable(),
          /** How many earlier days of this weekday the expectation rests on. Under two it is not made. */
          usualDays: z.int(),
        })
        .nullable(),
      /** One thing worth doing tonight. Only said: nothing is done by itself. */
      hint: z.object({ job: z.string(), at: z.string(), savesFils: z.int() }).nullable(),
    })
    .nullable(),
  /** The day before, whole. Null when nothing was sold then. */
  yesterday: z
    .object({
      businessDay: IsoDate,
      salesFils: z.int(),
      orders: z.int(),
      profitFils: z.int().nullable(),
      voids: z.int(),
      voidsFils: z.int(),
      best: z.object({ name: z.string(), nameAr: z.string().nullable() }).nullable(),
    })
    .nullable(),
  /** What the rest of today is expected to bring. */
  tonight: z.object({
    /** The whole day's expected sales. Null until there is enough history. */
    expectedFils: z.int().nullable(),
    basedOn: z.int(),
    bookings: z.int(),
    bookedGuests: z.int(),
    bookedValueFils: z.int().nullable(),
  }),
  /** Null when the person may not see attendance. */
  staff: z
    .object({
      here: z.int(),
      expected: z.int(),
      missing: z.array(z.object({ name: z.string(), nameAr: z.string().nullable(), from: z.string() })),
    })
    .nullable(),
  /** Suggested changes waiting for a decision. Null when the person may not see costs. */
  actions: z.object({ count: z.int(), worthFils: z.int() }).nullable(),
  hours: z.array(z.object({ hour: z.int(), salesFils: z.int(), lastWeekFils: z.int() })),
  openTables: z.object({ tables: z.int(), orders: z.int(), openFils: z.int() }).nullable(),
  drawers: z.array(z.object({ name: z.string(), person: z.string(), expectedFils: z.int() })).nullable(),
  best: z.object({ food: z.array(BestSeller), drinks: z.array(BestSeller) }),
  worst: z.object({ food: z.array(BestSeller), drinks: z.array(BestSeller) }),
  /** The days the sellers are counted over. */
  sellersFrom: IsoDate,
  attention: z.array(AttentionItem),
})
export type OwnerHome = z.infer<typeof OwnerHome>

export const SalesForecast = z.object({
  days: z.array(
    z.object({
      date: IsoDate,
      salesFils: z.int(),
      /** What made the estimate different from an ordinary week. */
      special: z.enum(['ramadan', 'holiday']).nullable(),
      /** How many earlier days it rests on. Few means a rough guess. */
      basedOn: z.int(),
      hours: z.array(z.object({ hour: z.int(), salesFils: z.int() })),
      bookedGuests: z.int(),
      /** The booked guests at what a guest usually spends. Null until enough guests have been counted. */
      bookedValueFils: z.int().nullable(),
      /** What catering clients agreed to pay for their events that day. */
      eventsFils: z.int(),
      /** What is on in town that day, and what it did before. The figures above already include it. */
      town: z.object({ titles: z.array(z.string()), liftBp: z.int().nullable() }),
    }),
  ),
  /** One guest's usual spend without VAT, over the last four weeks. */
  perGuestFils: z.int().nullable(),
  /** What was expected and what happened, for the last seven days. */
  lastWeek: z.array(z.object({ date: IsoDate, expectedFils: z.int(), actualFils: z.int() })),
  /** Average miss in basis points of what happened. Null without enough history. */
  missBp: z.int().nullable(),
})
export type SalesForecast = z.infer<typeof SalesForecast>

export const DaySummary = z.object({
  branchId: Id,
  businessDay: IsoDate,
  createdAt: IsoDateTime,
  salesFils: z.int(),
  orders: z.int(),
  lastWeekFils: z.int(),
  profitFils: z.int().nullable(),
  voidsFils: z.int(),
  voids: z.int(),
  discountsFils: z.int(),
  refundsFils: z.int(),
  cashShortFils: z.int(),
  best: z.object({ name: z.string(), nameAr: z.string().nullable() }).nullable(),
})
export type DaySummary = z.infer<typeof DaySummary>

const BranchQuery = z.object({ branchId: Id.optional() })

export const ReportScheduleInput = z.object({
  report: ReportKind,
  /** Null: every branch the receiver may see. */
  branchId: Id.nullable(),
  compare: CompareWith.default('none'),
  /** day: yesterday, each morning. week: Monday to Sunday. month: the month before. */
  every: z.enum(['day', 'week', 'month']),
  userIds: z.array(Id).min(1).max(30),
})
export type ReportScheduleInput = z.infer<typeof ReportScheduleInput>

export const ReportSchedule = ReportScheduleInput.extend({ id: Id })
export type ReportSchedule = z.infer<typeof ReportSchedule>

export const LostSales = z.object({
  /** Dishes that were off sale, the costliest first. */
  dishes: z.array(
    z.object({
      menuItemId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      minutesOut: z.int(),
      /** Milli portions it usually sells in that time. */
      qty: z.int(),
      /** Before VAT. Null when no earlier week can be compared. */
      fils: z.int().nullable(),
    }),
  ),
  /** Cancelled after the kitchen had kept them past their time. */
  kitchen: z.object({ lines: z.int(), fils: z.int() }),
  /** Parties that waited for a table and left. Null value when no guest spend is known. */
  tables: z.object({ parties: z.int(), guests: z.int(), fils: z.int().nullable() }),
  totalFils: z.int(),
})
export type LostSales = z.infer<typeof LostSales>

export const DemandDish = z.object({
  menuItemId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  /** Milli portions in the morning, midday, evening and late. */
  parts: z.array(z.int()),
  /** Of the total, what catering events ordered. */
  eventQty: z.int(),
  totalQty: z.int(),
  /** How far off the last days were for this dish, in basis points of what sold. */
  missBp: z.int().nullable(),
})

export const DemandForecast = z.object({
  date: z.iso.date(),
  kind: z.enum(['normal', 'ramadan', 'holiday', 'eid']),
  /** The name of the holiday, when the date is one. */
  holiday: z.object({ name: z.string(), nameAr: z.string() }).nullable(),
  /** The earlier days the figures are taken from, newest first. */
  basedOn: z.array(z.iso.date()),
  /** How many such days there must be before anything is said. */
  needed: z.int(),
  usualGuests: z.int(),
  bookedGuests: z.int(),
  /** 10000 leaves the figures as they were. */
  bookingBp: z.int(),
  /** Null until last year is known. */
  seasonBp: z.int().nullable(),
  town: z.object({ titles: z.array(z.string()), liftBp: z.int().nullable() }),
  dishes: z.array(DemandDish),
  /** How far off the same method was over the last days that traded. */
  miss: z.object({ days: z.int(), bp: z.int().nullable() }),
})
export type DemandForecast = z.infer<typeof DemandForecast>

export const PrepLine = z.object({
  ingredientId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  baseUnit: z.enum(['g', 'ml', 'pc']),
  /** Something the kitchen makes itself, such as a sauce: it goes on the prep list, not the order. */
  prepared: z.boolean(),
  /** All in milli base units. */
  needQty: z.int(),
  haveQty: z.int(),
  shortQty: z.int(),
})

export const PrepPlan = z.object({
  date: z.iso.date(),
  /** False when there is too little history and no catering event: then nothing is listed. */
  enough: z.boolean(),
  bookedGuests: z.int(),
  usualGuests: z.int(),
  lines: z.array(PrepLine),
  /** Expected dishes that have no recipe, so their ingredients are missing from the list. */
  withoutRecipe: z.array(z.object({ name: z.string(), nameAr: z.string().nullable() })),
  /** Null for a person who may not plan the rota. */
  staff: z
    .object({
      peakGuests: z.int(),
      /** Shifts the rota still lacks that day, by job and hours. */
      missing: z.array(z.object({ job: z.string(), from: z.string(), to: z.string(), count: z.int() })),
    })
    .nullable(),
})
export type PrepPlan = z.infer<typeof PrepPlan>

/** A change in basis points: 1000 is ten percent up, -1000 ten percent down. */
const ChangeBp = z.coerce.number().int().min(-9_000).max(30_000)

/** Each change is a thing and how much. A price change without a dish is for all of them. */
export const MarginWhatIfQuery = z.object({
  branchId: Id.optional(),
  /** A supplier's price for one ingredient. */
  ingredientId: Id.optional(),
  ingredientBp: ChangeBp.optional(),
  /** How much goes into one dish. */
  portionId: Id.optional(),
  portionBp: ChangeBp.optional(),
  /** What guests pay. */
  priceId: Id.optional(),
  priceBp: ChangeBp.optional(),
})

export const VenuePlanQuery = z.object({
  /** The branch the plans are about. Left out: the first the person may see. */
  branchId: Id.optional(),
  /** The hour it would open, in the UAE. */
  opensAt: z.coerce.number().int().min(0).max(23).optional(),
  wageBp: z.coerce.number().int().min(-5_000).max(10_000).optional(),
  /** A new branch as large as this share of the chosen one. */
  sizeBp: z.coerce.number().int().min(1_000).max(30_000).optional(),
  /** Its rent and other costs for four weeks. Left out: the same share of the chosen branch's. */
  otherFils: z.coerce.number().int().min(0).max(1_000_000_000).optional(),
  setUpFils: z.coerce.number().int().min(0).max(10_000_000_000).optional(),
})
export type VenuePlanQuery = z.infer<typeof VenuePlanQuery>

const PlanWeeks = z.object({
  salesFils: z.int(),
  foodFils: z.int(),
  staffFils: z.int(),
  otherFils: z.int(),
  leftFils: z.int(),
})

export const VenuePlan = z.object({
  branchId: Id,
  from: z.iso.date(),
  to: z.iso.date(),
  tradingDays: z.int(),
  /** Four weeks from the books. */
  weeks: PlanWeeks,
  /** Null when nothing was sold: then no hour is known. */
  opensAt: z.int().nullable(),
  closesAt: z.int().nullable(),
  hours: z
    .object({
      opensAt: z.int(),
      changeFils: z.int().nullable(),
      salesChangeFils: z.int().nullable(),
      staffChangeFils: z.int(),
      breakEvenPerDayFils: z.int().nullable(),
      /** actual: what those hours sold. branch: from a branch already open then. unknown: nothing says. */
      from: z.enum(['actual', 'branch', 'unknown']),
    })
    .nullable(),
  wages: z
    .object({ costFils: z.int(), moreSalesFils: z.int().nullable(), priceBp: z.int().nullable() })
    .nullable(),
  newBranch: PlanWeeks.extend({ paybackMonths: z.int().nullable() }).nullable(),
})
export type VenuePlan = z.infer<typeof VenuePlan>

export const Reach = z.object({
  /** On a venue's own server, the one branch it holds. Null in the cloud. */
  here: Id.nullable(),
  /** There: where the other branches are seen. */
  cloudUrl: z.string().nullable(),
  /** In the cloud: branches whose server has not been heard, and since when. Their newest sales are not counted. */
  missing: z.array(
    z.object({ branchId: Id, name: z.string(), nameAr: z.string().nullable(), since: IsoDateTime }),
  ),
})
export type Reach = z.infer<typeof Reach>

const Choice = z.object({ id: Id, name: z.string(), nameAr: z.string().nullable() })

export const WhatIfResult = z.object({
  /** The past days the quantities are taken from. */
  days: z.int(),
  tradingDays: z.int(),
  /** False when too few days traded to stand for a month. */
  enough: z.boolean(),
  needed: z.int(),
  ingredients: z.array(Choice),
  /** Dishes that sold and have a recipe: those the figures can be worked out for. */
  dishes: z.array(
    Choice.extend({
      /** Milli portions sold in the days. */
      qty: z.int(),
      /** One portion without VAT, what it sold for on average, and what it cost. */
      priceFils: z.int(),
      priceIfFils: z.int(),
      costFils: z.int(),
      costIfFils: z.int(),
      marginBp: z.int(),
      marginIfBp: z.int(),
      /** What the change is worth over the days, if as many are sold. */
      changeFils: z.int(),
      incomplete: z.boolean(),
    }),
  ),
  total: z.object({
    salesFils: z.int(),
    salesIfFils: z.int(),
    costFils: z.int(),
    costIfFils: z.int(),
    changeFils: z.int(),
  }),
  /** Dishes that sold but have no recipe, so they are left out. */
  withoutRecipe: z.int(),
})
export type WhatIfResult = z.infer<typeof WhatIfResult>

export const BranchCauses = z.object({
  /** The past days compared. */
  days: z.int(),
  /** A branch that traded fewer days than this is not judged. */
  needed: z.int(),
  /** The branch that sells most a day. Null when fewer than two can be judged. */
  leaderId: Id.nullable(),
  branches: z.array(
    z.object({
      branchId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      tradingDays: z.int(),
      salesPerDayFils: z.int(),
      billsPerDay: z.number(),
      averageBillFils: z.int(),
      foodCostBp: z.int().nullable(),
      /** Behind the leader in sales a day. */
      gapFils: z.int(),
      causes: z.array(
        z.object({
          cause: z.enum(['orders', 'bill', 'food_cost', 'discounts', 'voids']),
          filsPerDay: z.int(),
        }),
      ),
    }),
  ),
})
export type BranchCauses = z.infer<typeof BranchCauses>

export const SuggestedActions = z.object({
  /** The past days the portions are counted over. */
  days: z.int(),
  /** False until enough days have traded. */
  enough: z.boolean(),
  needed: z.object({ days: z.int(), portions: z.int() }),
  actions: z.array(
    z.object({
      kind: z.enum(['raise_price', 'take_off']),
      menuItemId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      priceFils: z.int(),
      costFils: z.int(),
      newPriceFils: z.int().nullable(),
      /** Milli portions sold in the days. */
      qty: z.int(),
      /** What it is worth over the days, if guests keep ordering as they do. */
      worthFils: z.int(),
    }),
  ),
})
export type SuggestedActions = z.infer<typeof SuggestedActions>

export const CustomReport = z.object({
  id: Id,
  name: z.string().trim().min(1).max(60),
  by: z.enum(CUSTOM_GROUPS),
  show: z.array(z.string()).max(12),
  channel: Channel.nullable(),
})
export type CustomReport = z.infer<typeof CustomReport>

export const Answer = z.object({
  /** Null when the question was not understood: nothing else is then filled. */
  report: ReportKind.nullable(),
  from: IsoDate,
  to: IsoDate,
  /** The question named no days, so the last seven were taken. */
  assumedPeriod: z.boolean(),
  branch: z.object({ id: Id, name: z.string(), nameAr: z.string().nullable() }).nullable(),
  dish: z.object({ id: Id, name: z.string(), nameAr: z.string().nullable() }).nullable(),
  /** Figures of the report's total row, or of the dish asked about, as the report has them. */
  figures: z.array(z.object({ key: z.string(), kind: InsightColumn.shape.kind, value: z.number() })),
  /** The first rows of the report, with its main column. */
  top: z.array(
    z.object({
      name: z.string().nullable(),
      nameAr: z.string().nullable(),
      code: z.string().nullable(),
      value: z.number(),
    }),
  ),
  topColumn: InsightColumn.nullable(),
})
export type Answer = z.infer<typeof Answer>

export const CameraSettings = z.object({
  /** One line for each camera. The address holds [start], [end], [start_unix], [end_unix], [date] or [time]. */
  cameras: z
    .array(z.object({ name: z.string().trim().min(1).max(40), pattern: z.string().trim().min(8).max(500) }))
    .max(12),
  minutesBefore: z.int().min(0).max(30),
  minutesAfter: z.int().min(0).max(30),
})
export type CameraSettings = z.infer<typeof CameraSettings>

export const CameraEvent = z.object({
  about: z.enum(['void', 'refund', 'drawer', 'difference']),
  ref: Id,
  /** For a drawer opening or a cash difference, which the till's screens name themselves. */
  branchId: Id.optional(),
  at: IsoDateTime.optional(),
})
export type CameraEvent = z.infer<typeof CameraEvent>

export const ContestInput = z.object({
  name: z.string().trim().min(2).max(80),
  prize: z.string().trim().min(2).max(120),
  /** sales: money sold without VAT. dishes: portions of the chosen dishes. Alcohol counts in neither. */
  metric: z.enum(['sales', 'dishes']),
  itemIds: z.array(Id).max(100).default([]),
  startsOn: IsoDate,
  endsOn: IsoDate,
})
export type ContestInput = z.input<typeof ContestInput>

const Place = z.object({ place: z.int(), name: z.string(), nameAr: z.string().nullable() })
const contestFields = {
  id: Id,
  name: z.string(),
  prize: z.string(),
  metric: z.enum(['sales', 'dishes']),
  startsOn: IsoDate,
  endsOn: IsoDate,
  state: z.enum(['coming', 'running', 'over']),
}
export const Contest = z.object({
  ...contestFields,
  itemIds: z.array(Id),
  standings: z.array(Place.extend({ userId: Id, score: z.number() })),
})
export type Contest = z.infer<typeof Contest>
export const MyContest = z.object({
  ...contestFields,
  mine: z.object({ place: z.int(), score: z.number() }).nullable(),
  /** Null: a colleague's money, which only the manager sees. */
  places: z.array(Place.extend({ score: z.number().nullable() })),
})
export type MyContest = z.infer<typeof MyContest>

export const EXCEPTION_KINDS = [
  'void_after_bill',
  'drawer_no_sale',
  'repeat_discount',
  'refund_no_guest',
] as const
export const ExceptionKind = z.enum(EXCEPTION_KINDS)
export type ExceptionKind = z.infer<typeof ExceptionKind>

/** One fact worth a look, as it stands in the records. Never a judgement. */
export const Exception = z.object({
  kind: ExceptionKind,
  ref: z.string(),
  at: IsoDateTime,
  byName: z.string().nullable(),
  /** The dish or the document it is about. */
  subject: z.string().nullable(),
  guestName: z.string().nullable(),
  valueFils: z.int().nullable(),
  count: z.int(),
  reason: z.string().nullable(),
  from: IsoDate,
  to: IsoDate,
  /** What the person concerned had to say. */
  sides: z.array(z.object({ said: z.string(), writtenBy: z.string(), at: IsoDateTime })),
})
export type Exception = z.infer<typeof Exception>

export const insightsApi = {
  exceptions: endpoint({
    method: 'GET',
    path: '/insights/exceptions',
    summary: 'What is worth a look in this branch',
    access: 'insights.review_exceptions',
    scope: 'branch',
    query: z.object({ days: z.coerce.number().int().min(1).max(90).default(14) }),
    response: z.array(Exception),
  }),
  addSide: endpoint({
    method: 'POST',
    path: '/insights/exceptions/side',
    summary: 'Write the side of the person concerned beside a fact',
    access: 'insights.review_exceptions',
    scope: 'branch',
    body: z.object({
      about: ExceptionKind,
      ref: z.string().min(1).max(200),
      said: z.string().trim().min(3).max(500),
    }),
    response: Ok,
  }),
  contests: endpoint({
    method: 'GET',
    path: '/insights/contests',
    summary: 'The staff contests of this branch and their standings',
    access: 'insights.manage_contests',
    scope: 'branch',
    response: z.array(Contest),
  }),
  saveContest: endpoint({
    method: 'PUT',
    path: '/insights/contests/:id',
    summary: 'Start or change a staff contest',
    access: 'insights.manage_contests',
    scope: 'branch',
    params: IdParams,
    body: ContestInput,
    response: Ok,
  }),
  removeContest: endpoint({
    method: 'DELETE',
    path: '/insights/contests/:id',
    summary: 'Remove a staff contest',
    access: 'insights.manage_contests',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
  myContests: endpoint({
    method: 'GET',
    path: '/insights/my-contests',
    summary: 'The contests I am in, and my place',
    access: 'session',
    scope: 'branch',
    response: z.array(MyContest),
  }),
  cameraSettings: endpoint({
    method: 'GET',
    path: '/insights/cameras',
    summary: 'The camera addresses of this branch',
    access: 'identity.manage_company',
    scope: 'branch',
    response: CameraSettings,
  }),
  saveCameraSettings: endpoint({
    method: 'PUT',
    path: '/insights/cameras',
    summary: 'Write the camera addresses of this branch',
    access: 'identity.manage_company',
    scope: 'branch',
    body: CameraSettings,
    response: Ok,
  }),
  camerasHere: endpoint({
    method: 'GET',
    path: '/insights/cameras/count',
    summary: 'Whether this branch has cameras to open',
    access: 'insights.cameras',
    scope: 'branch',
    response: z.object({ count: z.int() }),
  }),
  openCameras: endpoint({
    method: 'POST',
    path: '/insights/cameras/open',
    summary: 'Links into the cameras at the minute of an event, written in the log',
    access: 'insights.cameras',
    body: CameraEvent,
    response: z.object({ links: z.array(z.object({ name: z.string(), url: z.string() })) }),
  }),
  schedules: endpoint({
    method: 'GET',
    path: '/insights/schedules',
    summary: 'Reports that are sent by themselves, and who can receive them',
    access: 'insights.manage_alerts',
    wholeCompany: true,
    only: 'cloud',
    response: z.object({
      schedules: z.array(ReportSchedule),
      people: z.array(z.object({ id: Id, name: z.string(), nameAr: z.string().nullable() })),
    }),
  }),
  saveSchedule: endpoint({
    method: 'PUT',
    path: '/insights/schedules/:id',
    summary: 'Send a report by itself every day, week or month',
    access: 'insights.manage_alerts',
    wholeCompany: true,
    only: 'cloud',
    params: IdParams,
    body: ReportScheduleInput,
    response: Ok,
  }),
  removeSchedule: endpoint({
    method: 'DELETE',
    path: '/insights/schedules/:id',
    summary: 'Stop sending a report',
    access: 'insights.manage_alerts',
    wholeCompany: true,
    only: 'cloud',
    params: IdParams,
    response: Ok,
  }),
  today: endpoint({
    method: 'GET',
    path: '/insights/home/three',
    summary: 'The three things worth most money this morning',
    access: 'insights.view',
    query: BranchQuery,
    response: TodayThree,
  }),
  putOffToday: endpoint({
    method: 'POST',
    path: '/insights/home/three/later',
    summary: 'Leave one of the three things until tomorrow',
    access: 'insights.view',
    body: z.object({ key: z.string().min(1).max(100) }),
    response: Ok,
  }),
  home: endpoint({
    method: 'GET',
    path: '/insights/home',
    summary: "The owner's day at a glance",
    access: 'insights.view',
    query: BranchQuery,
    response: OwnerHome,
  }),
  report: endpoint({
    method: 'GET',
    path: '/insights/reports/:report',
    summary: 'One report, with the period it is compared with',
    access: 'insights.view',
    params: z.object({ report: ReportKind }),
    query: InsightQuery,
    response: InsightReport,
  }),
  why: endpoint({
    method: 'GET',
    path: '/insights/why',
    summary: 'The bills behind one figure of a report',
    access: 'insights.view',
    query: WhyQuery,
    response: WhyAnswer,
  }),
  whyBill: endpoint({
    method: 'GET',
    path: '/insights/why/bills/:id',
    summary: 'What was on one of those bills',
    access: 'insights.view',
    params: IdParams,
    response: WhyBill,
  }),
  changes: endpoint({
    method: 'GET',
    path: '/insights/changes',
    summary: 'Changes of the last half year and what the figures did after each',
    access: 'insights.view',
    query: BranchQuery,
    response: z.array(ChangeReview),
  }),
  noteChange: endpoint({
    method: 'PUT',
    path: '/insights/changes/:id',
    summary: 'Write down a change the system cannot see, such as new opening hours',
    access: 'insights.plan',
    params: IdParams,
    body: ChangeNoteInput,
    response: Ok,
  }),
  removeChange: endpoint({
    method: 'DELETE',
    path: '/insights/changes/:id',
    summary: 'Take a noted change off the list',
    access: 'insights.plan',
    params: IdParams,
    response: Ok,
  }),
  priceTrials: endpoint({
    method: 'GET',
    path: '/insights/price-trials',
    summary: 'Prices being tried or tried, and what came of them',
    access: 'insights.view',
    response: z.array(PriceTrial),
  }),
  startPriceTrial: endpoint({
    method: 'PUT',
    path: '/insights/price-trials/:id',
    summary: 'Try another price for one dish in one branch for two weeks, from tomorrow',
    access: 'catalog.manage_prices',
    wholeCompany: true,
    params: IdParams,
    body: PriceTrialInput,
    response: Ok,
  }),
  stopPriceTrial: endpoint({
    method: 'POST',
    path: '/insights/price-trials/:id/stop',
    summary: 'End a price trial now: the old price returns',
    access: 'catalog.manage_prices',
    wholeCompany: true,
    params: IdParams,
    response: Ok,
  }),
  keepPriceTrial: endpoint({
    method: 'POST',
    path: '/insights/price-trials/:id/keep',
    summary: 'Keep the tried price in that branch',
    access: 'catalog.manage_prices',
    wholeCompany: true,
    params: IdParams,
    response: Ok,
  }),
  seats: endpoint({
    method: 'GET',
    path: '/insights/seats',
    summary: 'What a seat earns, by table, area, day and hour',
    access: 'insights.view',
    query: z.object({ from: IsoDate, to: IsoDate, branchId: Id }),
    response: SeatsAnswer,
  }),
  townEvents: endpoint({
    method: 'GET',
    path: '/insights/town',
    summary: 'What is on in town, with what it did before',
    access: 'insights.view',
    query: BranchQuery,
    response: z.array(TownEvent),
  }),
  saveTownEvent: endpoint({
    method: 'PUT',
    path: '/insights/town/:id',
    summary: 'Write down something that is on in town',
    access: 'insights.plan',
    params: IdParams,
    body: TownEventInput,
    response: Ok,
  }),
  removeTownEvent: endpoint({
    method: 'DELETE',
    path: '/insights/town/:id',
    summary: 'Take an event off the list',
    access: 'insights.plan',
    params: IdParams,
    response: Ok,
  }),
  importTownEvents: endpoint({
    method: 'POST',
    path: '/insights/town/import',
    summary: 'Bring in a list of events from a sheet',
    access: 'insights.plan',
    wholeCompany: true,
    body: TownImport,
    response: z.object({ saved: z.int() }),
  }),
  neighbourPrices: endpoint({
    method: 'GET',
    path: '/insights/neighbours',
    summary: 'Neighbours’ prices beside ours, for one branch',
    access: 'insights.view',
    query: z.object({ branchId: Id }),
    response: z.array(NeighbourDish),
  }),
  noteNeighbourPrice: endpoint({
    method: 'PUT',
    path: '/insights/neighbours/:id',
    summary: 'Write down what a neighbour asks',
    access: 'insights.plan',
    params: IdParams,
    body: NeighbourPriceInput,
    response: Ok,
  }),
  removeNeighbourPrice: endpoint({
    method: 'DELETE',
    path: '/insights/neighbours/:id',
    summary: 'Take a noted price off',
    access: 'insights.plan',
    params: IdParams,
    response: Ok,
  }),
  forecast: endpoint({
    method: 'GET',
    path: '/insights/forecast',
    summary: 'Expected sales of the next seven days, and how good the last estimate was',
    access: 'insights.view',
    query: BranchQuery,
    response: SalesForecast,
  }),
  demand: endpoint({
    method: 'GET',
    path: '/insights/demand',
    summary: 'What each dish is expected to sell on one day, by part of the day',
    access: 'insights.view',
    query: BranchQuery.extend({ date: z.iso.date().optional() }),
    response: DemandForecast,
  }),
  prep: endpoint({
    method: 'GET',
    path: '/insights/prep',
    summary:
      'What one day needs in the kitchen and on the floor, from bookings, events and what usually sells',
    access: 'insights.view',
    query: BranchQuery.extend({ date: z.iso.date().optional() }),
    response: PrepPlan,
  }),
  whatIf: endpoint({
    method: 'GET',
    path: '/insights/what-if',
    summary: 'What a change of supplier price, portion or menu price would do to margin and profit',
    access: 'stock.view_cost',
    query: MarginWhatIfQuery,
    response: WhatIfResult,
  }),
  lost: endpoint({
    method: 'GET',
    path: '/insights/lost',
    summary: 'What was not sold because a dish was out, the kitchen too slow or no table was free',
    access: 'insights.view',
    query: BranchQuery.extend({ from: z.iso.date(), to: z.iso.date() }),
    response: LostSales,
  }),
  plan: endpoint({
    method: 'GET',
    path: '/insights/plan',
    summary: 'Other opening hours, other wages or one more branch, tried against the last four weeks',
    access: 'ledger.view',
    query: VenuePlanQuery,
    response: VenuePlan,
  }),
  reach: endpoint({
    method: 'GET',
    path: '/insights/reach',
    summary: 'Which branches the figures here cover, and which have not been heard from',
    access: 'insights.view',
    response: Reach,
  }),
  branchCauses: endpoint({
    method: 'GET',
    path: '/insights/branch-causes',
    summary: 'Branches side by side, and why one does worse than the best',
    access: 'insights.view',
    response: BranchCauses,
  }),
  suggestedActions: endpoint({
    method: 'GET',
    path: '/insights/actions',
    summary: 'What is worth changing, and what it would be worth. Changes nothing',
    access: 'stock.view_cost',
    response: SuggestedActions,
  }),
  raisePrice: endpoint({
    method: 'POST',
    path: '/insights/actions/raise-price',
    summary: 'Approve a suggested price',
    access: 'catalog.manage_prices',
    wholeCompany: true,
    body: z.object({ menuItemId: Id, priceFils: z.int().min(1) }),
    response: Ok,
  }),
  takeOff: endpoint({
    method: 'POST',
    path: '/insights/actions/take-off',
    summary: 'Approve taking a dish off the menu',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    body: z.object({ menuItemId: Id }),
    response: Ok,
  }),
  dismissAction: endpoint({
    method: 'POST',
    path: '/insights/actions/dismiss',
    summary: 'Leave a suggestion for a month',
    access: 'catalog.manage_prices',
    wholeCompany: true,
    body: z.object({ menuItemId: Id }),
    response: Ok,
  }),
  customReports: endpoint({
    method: 'GET',
    path: '/insights/custom-reports',
    summary: 'The reports somebody put together and named',
    access: 'insights.view',
    response: z.array(CustomReport),
  }),
  saveCustomReport: endpoint({
    method: 'PUT',
    path: '/insights/custom-reports/:id',
    summary: 'Keep a report of one’s own under a name',
    access: 'insights.manage_alerts',
    wholeCompany: true,
    params: IdParams,
    body: CustomReport.omit({ id: true }),
    response: Ok,
  }),
  removeCustomReport: endpoint({
    method: 'POST',
    path: '/insights/custom-reports/:id/remove',
    summary: 'Forget a saved report',
    access: 'insights.manage_alerts',
    wholeCompany: true,
    params: IdParams,
    response: Ok,
  }),
  ask: endpoint({
    method: 'GET',
    path: '/insights/ask',
    summary: 'A question in words, answered with the report it means and that report’s own figures',
    access: 'insights.view',
    query: z.object({ q: z.string().trim().min(2).max(300) }),
    response: Answer,
  }),
  summaries: endpoint({
    method: 'GET',
    path: '/insights/summaries',
    summary: 'The daily summaries, newest first',
    access: 'insights.view',
    query: BranchQuery,
    response: z.array(DaySummary),
  }),
  alertSettings: endpoint({
    method: 'GET',
    path: '/insights/alerts',
    summary: 'The alert rules and who can be told',
    access: 'insights.manage_alerts',
    wholeCompany: true,
    response: InsightAlertSettings,
  }),
  saveAlertRule: endpoint({
    method: 'PUT',
    path: '/insights/alerts/:kind',
    summary: 'Change one alert rule',
    access: 'insights.manage_alerts',
    wholeCompany: true,
    params: z.object({ kind: AlertKind }),
    body: AlertRule.omit({ kind: true }),
    response: Ok,
  }),
  fees: endpoint({
    method: 'GET',
    path: '/insights/fees',
    summary: 'Commission and card rates used for profit per dish',
    access: 'insights.view',
    response: InsightFees,
  }),
  saveFees: endpoint({
    method: 'PUT',
    path: '/insights/fees',
    summary: 'Change the commission and card rates',
    access: 'insights.manage_alerts',
    wholeCompany: true,
    body: InsightFees,
    response: Ok,
  }),
  heartbeat: endpoint({
    method: 'POST',
    path: '/insights/heartbeat',
    summary: 'A till or kitchen screen says it is switched on',
    access: 'session',
    scope: 'branch',
    response: Ok,
  }),
  rebuild: endpoint({
    method: 'POST',
    path: '/insights/rebuild',
    summary: 'Work the figures out again from the invoices and stock records',
    access: 'insights.manage_alerts',
    wholeCompany: true,
    body: z.object({ from: IsoDate, to: IsoDate }),
    response: z.object({ documents: z.int() }),
  }),
}
export * from './energy.ts'

// ----- How we compare with similar venues -----

export const ComparedMetric = z.enum(['avg_bill', 'food_cost', 'discounts', 'cancelled'])
export const ComparisonRow = z.object({
  metric: ComparedMetric,
  /** This company's own figure. Fils for the average bill, basis points otherwise. */
  yours: z.number().nullable(),
  /** The others: a quarter lie under low, half under middle, three quarters under high. Null: too few to say. */
  others: z.object({ low: z.number(), middle: z.number(), high: z.number() }).nullable(),
})
export const ComparisonGroup = z.object({
  venueType: z.string(),
  /** Null: venues of this kind in all emirates. */
  emirate: z.string().nullable(),
  rows: z.array(ComparisonRow),
})
export const Comparison = z.object({
  agreed: z.boolean(),
  /** The finished month compared, when there is one. */
  month: z.string().nullable(),
  /** How many other companies' venues it takes before anything is shown. */
  leastOthers: z.number(),
  groups: z.array(ComparisonGroup),
})
export type Comparison = z.infer<typeof Comparison>

export const comparisonApi = {
  comparison: endpoint({
    method: 'GET',
    path: '/insights/comparison',
    summary: 'How we compare with similar venues, only from ten others up and for companies that agreed',
    access: 'insights.view',
    only: 'cloud',
    wholeCompany: true,
    response: Comparison,
  }),
  agree: endpoint({
    method: 'PUT',
    path: '/insights/comparison/consent',
    summary: 'Take part in the comparison, or stop',
    access: 'identity.manage_company',
    only: 'cloud',
    wholeCompany: true,
    body: z.object({ agreed: z.boolean() }),
    response: Ok,
  }),
}
