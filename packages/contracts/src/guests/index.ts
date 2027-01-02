import { z } from 'zod'
import { ConnectorInfo, ConnectorValues } from '../shared/connectors.ts'
import { endpoint } from '../shared/endpoint.ts'
import {
  Channel,
  GuestBrand,
  Id,
  IdParams,
  IsoDate,
  IsoDateTime,
  Language,
  Name,
  Ok,
  Page,
  paged,
} from '../shared/fields.ts'
import { Allergen, FoodTag } from '../shared/food.ts'
import { WalletLinks } from '../shared/wallet.ts'
import { WhyReason } from './complaints.ts'
import { Child } from './family.ts'
import { OwedPromise } from './promises.ts'

/** Public contract of the guests module: endpoints, schemas and types. */

/** What the people serving and cooking need to know about a guest. Sent along with every order. */
export const OrderGuest = z.object({
  id: Id,
  name: z.string(),
  /** Short number the guest can say at the till. */
  regularNumber: z.string().nullable(),
  vip: z.boolean(),
  visits: z.int(),
  /** The groups the guest is in. Some prices are for one group only. */
  tags: z.array(z.string()).optional(),
  /** Safety warnings. An order that contains one is stopped until a person confirms. */
  allergies: z.array(z.object({ allergen: Allergen, note: z.string().nullable() })),
  /** Wishes, applied to the order by themselves where the dish has a matching "leave out" option. */
  avoids: z.array(FoodTag),
  note: z.string().nullable(),
  /** Not to be served, with the reason. Shown to managers only. */
  blocked: z.boolean(),
  /** What the house still owes them from the promise book. */
  promises: z.array(OwedPromise).optional(),
  /** Their children on the family card: the ones whose allergies matter at this table. */
  children: z.array(Child).optional(),
})
export type OrderGuest = z.infer<typeof OrderGuest>

/** What a guest agreed to, in the exact words they saw. Kept with every consent. */
export const CONSENT_WORDING = {
  family: {
    en: 'I am the parent or guardian. I agree that you keep my child’s first name, month of birth and allergies, to serve them safely and remember their birthday.',
    ar: 'أنا ولي الأمر. أوافق على أن تحتفظوا بالاسم الأول لطفلي وشهر ميلاده وحساسيته، لخدمته بأمان وتذكّر عيد ميلاده.',
  },
  allergy: {
    en: 'I agree that you keep my allergies and use them to keep my food safe.',
    ar: 'أوافق على أن تحتفظوا بمعلومات الحساسية لديّ وتستخدموها للحفاظ على سلامة طعامي.',
  },
  marketing: {
    en: 'I agree to receive offers and news by the channels chosen. I can stop at any time, free of charge.',
    ar: 'أوافق على استلام العروض والأخبار عبر الوسائل المختارة، ويمكنني إيقافها في أي وقت مجانًا.',
  },
} as const

export const MARKETING_CHANNELS = ['whatsapp', 'sms', 'email', 'call', 'app'] as const
export const MarketingChannel = z.enum(MARKETING_CHANNELS)
export type MarketingChannel = z.infer<typeof MarketingChannel>

/** Wishes offered with one tap. Any other food tag can be added too. */
export const COMMON_AVOIDS = [
  'onion',
  'garlic',
  'tomato',
  'coriander',
  'chili',
  'mushroom',
  'cheese',
  'mayonnaise',
  'pickles',
  'olives',
  'sugar',
  'ice',
] as const

const short = (max: number) => z.string().trim().max(max)
const optional = (max: number) => short(max).nullish()
const Phone = short(30).min(5, 'phone')
export const Birthday = z.object({
  month: z.int().min(1).max(12),
  day: z.int().min(1).max(31),
  /** The year is not needed. */
  year: z.int().min(1900).max(2100).nullish(),
})

export const GuestInput = z.object({
  name: Name,
  phones: z.array(Phone).max(5).default([]),
  language: Language.default('en'),
  email: z.email().nullish(),
  birthday: Birthday.nullish(),
  companyName: optional(200),
  trn: z
    .string()
    .regex(/^1\d{13}3$/, '15 digits, starting with 1 and ending with 3')
    .nullish(),
  note: optional(1000),
  tags: z.array(short(40).min(1)).max(20).default([]),
  avoids: z.array(FoodTag).max(30).default([]),
})
export type GuestInput = z.infer<typeof GuestInput>

export const AllergyList = z.array(z.object({ allergen: Allergen, note: optional(200) })).max(20)

export const GuestSummary = z.object({
  id: Id,
  name: z.string(),
  regularNumber: z.string(),
  phone: z.string().nullable(),
  language: Language,
  vip: z.boolean(),
  blocked: z.boolean(),
  tags: z.array(z.string()),
  visits: z.int(),
  lastVisit: IsoDate.nullable(),
  monthlyFils: z.int(),
  slipping: z.boolean(),
})
export type GuestSummary = z.infer<typeof GuestSummary>

/** The little that people taking orders see. */
export const GuestCard = z.object({
  id: Id,
  name: z.string(),
  regularNumber: z.string(),
  /** Only the last digits, enough to tell two people apart. */
  phoneEnd: z.string().nullable(),
  vip: z.boolean(),
  blocked: z.boolean(),
  visits: z.int(),
  avoids: z.array(FoodTag),
  allergies: z.array(z.object({ allergen: Allergen, note: z.string().nullable() })),
  note: z.string().nullable(),
  usual: z.array(z.object({ name: z.string(), nameAr: z.string().nullable() })),
  promises: z.array(OwedPromise).default([]),
  children: z.array(Child).default([]),
  /** Their stamp cards, so that whoever serves them sees a free one coming. */
  stamps: z.array(
    z.object({ name: z.string(), nameAr: z.string().nullable(), have: z.int(), need: z.int() }),
  ),
})
export type GuestCard = z.infer<typeof GuestCard>

export const Favourite = z.object({
  menuItemId: Id.nullable(),
  name: z.string(),
  nameAr: z.string().nullable(),
  times: z.number(),
  options: z.array(z.object({ name: z.string(), nameAr: z.string().nullable() })),
})
export type Favourite = z.infer<typeof Favourite>

export const Habits = z.object({
  visits: z.int(),
  firstVisit: IsoDate.nullable(),
  lastVisit: IsoDate.nullable(),
  totalFils: z.int(),
  averageFils: z.int(),
  monthlyFils: z.int(),
  yearFils: z.int(),
  /** 0 is Sunday. */
  usualWeekday: z.int().nullable(),
  usualHour: z.int().nullable(),
  usualParty: z.int().nullable(),
  usualBranchId: Id.nullable(),
  usualGapDays: z.int().nullable(),
  regular: z.boolean(),
  favourites: z.object({ food: z.array(Favourite), drinks: z.array(Favourite) }),
  channels: z.array(z.object({ channel: Channel, times: z.int() })),
})
export type Habits = z.infer<typeof Habits>

export const ConsentRecord = z.object({
  id: Id,
  purpose: z.enum(['allergy', 'marketing', 'family']),
  channel: MarketingChannel.nullable(),
  granted: z.boolean(),
  at: IsoDateTime,
  source: z.string(),
  wording: z.string(),
  recordedBy: z.string().nullable(),
})
export type ConsentRecord = z.infer<typeof ConsentRecord>

/** Stands for the guest's cashback among the rewards of a bill. Not a reward somebody set up. */
export const CASHBACK_REWARD = '00000000-0000-0000-0000-000000000001'
/** A reward somebody set up, or the cashback, whose marker is not an id anything else would accept. */
export const RewardRef = z.union([z.literal(CASHBACK_REWARD), Id])

export const LoyaltyState = z.object({
  cashbackFils: z.int(),
  points: z.int(),
  /** Whether the house gives points at all. */
  pointsOn: z.boolean(),
  pointsValueFils: z.int(),
  tier: z.object({ name: z.string(), nameAr: z.string().nullable() }).nullable(),
  stamps: z.array(
    z.object({ rewardId: Id, name: z.string(), nameAr: z.string().nullable(), have: z.int(), need: z.int() }),
  ),
  rewards: z.array(
    z.object({
      rewardId: RewardRef,
      name: z.string(),
      nameAr: z.string().nullable(),
      paysWith: z.enum(['points', 'stamps']),
      cost: z.int(),
      gives: z.enum(['item', 'amount']),
      menuItemIds: z.array(Id),
      amountFils: z.int().nullable(),
      available: z.boolean(),
    }),
  ),
  birthdayToday: z.boolean(),
})
export type LoyaltyState = z.infer<typeof LoyaltyState>

export const LoyaltyEntry = z.object({
  id: Id,
  at: IsoDateTime,
  kind: z.enum(['earn', 'reverse', 'redeem', 'cancel', 'expire', 'adjust', 'birthday', 'merge']),
  /** The stamp card it belongs to. Empty for points. */
  card: z.string().nullable(),
  amount: z.int(),
  reason: z.string().nullable(),
  expiresOn: IsoDate.nullable(),
  by: z.string().nullable(),
})
export type LoyaltyEntry = z.infer<typeof LoyaltyEntry>

export const GuestProfile = z.object({
  id: Id,
  regularNumber: z.string(),
  name: z.string(),
  phones: z.array(z.string()),
  language: Language,
  email: z.string().nullable(),
  birthday: Birthday.nullable(),
  companyName: z.string().nullable(),
  trn: z.string().nullable(),
  note: z.string().nullable(),
  tags: z.array(z.string()),
  avoids: z.array(FoodTag),
  vip: z.boolean(),
  blockedReason: z.string().nullable(),
  /** Null when the person looking may not see allergies. */
  allergies: z.array(z.object({ allergen: Allergen, note: z.string().nullable() })).nullable(),
  marketing: z.array(MarketingChannel),
  consents: z.array(ConsentRecord),
  habits: Habits,
  recent: z.array(
    z.object({
      invoiceId: Id,
      at: IsoDateTime,
      branchId: Id,
      totalFils: z.int(),
      items: z.array(z.object({ name: z.string(), nameAr: z.string().nullable(), qty: z.number() })),
    }),
  ),
  slip: z
    .object({ id: Id, daysSince: z.int(), usualDays: z.int(), action: z.string().nullable() })
    .nullable(),
  createdAt: IsoDateTime,
})
export type GuestProfile = z.infer<typeof GuestProfile>

/** When is a regular missing? Settings with defaults that suit most venues. */
export const RhythmSettings = z.object({
  /** Fewer visits than this and nobody is called a regular. */
  minVisits: z.int().min(3).max(20),
  /** Someone who comes less often than this is not followed. */
  maxUsualGapDays: z.int().min(7).max(180),
  /** The silence must be this many times the usual gap... */
  factorPercent: z.int().min(120).max(500),
  /** ...and at least this many days longer than usual. */
  minExtraDays: z.int().min(1).max(60),
  /** Days in the summer break do not count as silence. MM-DD. */
  summerBreak: z.boolean(),
  summerFrom: z.string().regex(/^\d\d-\d\d$/),
  summerTo: z.string().regex(/^\d\d-\d\d$/),
  ramadan: z.boolean(),
})
export type RhythmSettings = z.infer<typeof RhythmSettings>

export const SlipAction = z.enum(['called', 'messaged', 'noted', 'offer', 'dismissed'])
export const SlippingGuest = z.object({
  id: Id,
  guestId: Id,
  name: z.string(),
  regularNumber: z.string(),
  phone: z.string().nullable(),
  vip: z.boolean(),
  lastVisit: IsoDate,
  daysSince: z.int(),
  usualDays: z.int(),
  monthlyFils: z.int(),
  usual: z.array(z.object({ name: z.string(), nameAr: z.string().nullable() })),
  suggestion: z.enum(['apologise', 'call', 'message', 'greet']),
  action: SlipAction.nullable(),
  actionNote: z.string().nullable(),
  actionAt: IsoDateTime.nullable(),
  actionBy: z.string().nullable(),
  returnedOn: IsoDate.nullable(),
  /** They agreed to messages and were not asked in the last half year. */
  canAsk: z.boolean(),
  askedAt: IsoDateTime.nullable(),
  why: WhyReason.nullable(),
  whyComment: z.string().nullable(),
})
export type SlippingGuest = z.infer<typeof SlippingGuest>

export const TodayGuest = z.object({
  guestId: Id,
  name: z.string(),
  regularNumber: z.string(),
  vip: z.boolean(),
  blocked: z.boolean(),
  visits: z.int(),
  /** here: has an open order. booked: has a reservation today. usual: usually comes on a day like this. */
  why: z.enum(['here', 'booked', 'usual']),
  tables: z.array(z.string()),
  at: IsoDateTime.nullable(),
  usualHour: z.int().nullable(),
  avoids: z.array(FoodTag),
  allergies: z.array(z.object({ allergen: Allergen, note: z.string().nullable() })),
  usual: z.array(z.object({ name: z.string(), nameAr: z.string().nullable() })),
  note: z.string().nullable(),
  promises: z.array(OwedPromise).default([]),
  children: z.array(Child).default([]),
})
export type TodayGuest = z.infer<typeof TodayGuest>

export const Tier = z.object({
  name: Name,
  nameAr: optional(120),
  /** Spend in the last twelve months that reaches this tier. */
  minYearFils: z.int().min(0),
  /** 10000 earns as usual, 15000 one and a half times. */
  multiplierBp: z.int().min(10_000).max(50_000),
})
export type Tier = z.infer<typeof Tier>

export const LoyaltySettings = z.object({
  /** Points for each dirham spent. 0 switches points off. */
  pointsPerAed: z.number().min(0).max(100),
  /** What one point is worth, in fils, when owed to guests. */
  pointValueFils: z.number().min(0).max(100),
  /** Months until unused points and stamps expire. 0 means never. */
  expiryMonths: z.int().min(0).max(60),
  birthdayPoints: z.int().min(0).max(100_000),
  tiers: z.array(Tier).max(5),
  /** A share of what is paid, given back as money off a later bill. Zero: none. */
  cashbackBp: z.int().min(0).max(2_000).default(0),
  /** Money off a later bill for bringing a friend: to the member, and to the friend. Both zero: off. */
  referralReferrerFils: z.int().min(0).max(100_000).default(0),
  referralFriendFils: z.int().min(0).max(100_000).default(0),
  /** The smallest first bill of the friend that counts. */
  referralMinBillFils: z.int().min(0).max(10_000_000).default(0),
  /** How many friends one member is rewarded for in a month. */
  referralMonthlyMax: z.int().min(1).max(100).default(5),
})
export type LoyaltySettings = z.infer<typeof LoyaltySettings>

export const RewardInput = z.object({
  name: Name,
  nameAr: optional(120),
  paysWith: z.enum(['points', 'stamps']),
  /** Points needed, or stamps needed: 9 stamps for "the 10th coffee free". */
  cost: z.int().min(1).max(1_000_000),
  gives: z.enum(['item', 'amount']),
  menuItemIds: z.array(Id).max(200).default([]),
  amountFils: z.int().min(1).nullish(),
  /** What giving it away costs, for the total owed to guests. */
  valueFils: z.int().min(0).default(0),
  active: z.boolean().default(true),
})
export type RewardInput = z.input<typeof RewardInput>
export const Reward = RewardInput.extend({ id: Id })
export type Reward = z.infer<typeof Reward>

export const ReferralSummary = z.object({ rewarded: z.int(), givenFils: z.int() })
export type ReferralSummary = z.infer<typeof ReferralSummary>

export const Liability = z.object({
  pointsCount: z.int(),
  pointsFils: z.int(),
  stampsFils: z.int(),
  cashbackFils: z.int(),
  giftCardFils: z.int(),
  storeCreditFils: z.int(),
  passFils: z.int(),
  totalFils: z.int(),
})
export type Liability = z.infer<typeof Liability>

export const ValueKind = z.enum(['gift_card', 'store_credit', 'pass'])
export const IssueValue = z.object({
  kind: ValueKind,
  /** Fils, or the number of uses for a pass. */
  amount: z.int().min(1).max(100_000_000),
  /** What was paid for it. For gift cards the amount itself. */
  paidFils: z.int().min(0).nullish(),
  guestId: Id.nullish(),
  label: optional(120),
  menuItemIds: z.array(Id).max(200).default([]),
  expiresOn: IsoDate.nullish(),
  reason: optional(300),
})
export type IssueValue = z.input<typeof IssueValue>

export const ValueAccount = z.object({
  id: Id,
  kind: ValueKind,
  codeEnd: z.string(),
  guestId: Id.nullable(),
  guestName: z.string().nullable(),
  label: z.string().nullable(),
  original: z.int(),
  balance: z.int(),
  /** What the business still owes on it. */
  owedFils: z.int(),
  expiresOn: IsoDate.nullable(),
  issuedAt: IsoDateTime,
})
export type ValueAccount = z.infer<typeof ValueAccount>

export const SegmentField = z.enum([
  'visits',
  'days_since_visit',
  'monthly_fils',
  'total_fils',
  'lunch_percent',
  'birthday_month',
  'vip',
  'tag',
  'language',
  'favourite_item',
  'branch',
])
export const SegmentRule = z.object({
  field: SegmentField,
  op: z.enum(['at_least', 'at_most', 'is']),
  value: z.union([z.int(), z.string().max(60), z.boolean()]),
})
export type SegmentRule = z.infer<typeof SegmentRule>
export const READY_SEGMENTS = [
  'all',
  'regular',
  'new',
  'slipping',
  'big_spenders',
  'birthdays',
  'lunch',
  'vip',
  /** The do-not-serve list. No campaign reaches them. */
  'blocked',
] as const
export const ReadySegment = z.enum(READY_SEGMENTS)
export type ReadySegment = z.infer<typeof ReadySegment>
export const Audience = z.union([
  z.object({ ready: ReadySegment }),
  z.object({ rules: z.array(SegmentRule).min(1).max(8) }),
  z.object({ segmentId: Id }),
])
export type Audience = z.infer<typeof Audience>

/** What one sentence of the owner asks for. */
export const AssistantKind = z.enum([
  'quiet_day',
  'new_dish',
  'bring_back',
  'birthdays',
  'lunch',
  'thank_regulars',
  'general',
])
export type AssistantKind = z.infer<typeof AssistantKind>

export const AssistantProposal = z.object({
  kind: AssistantKind,
  /** 0 is Sunday. Null: no day is meant. */
  weekday: z.int().nullable(),
  /** Average takings of that weekday, and of the other days, over the last eight weeks. */
  dayFils: z.int().nullable(),
  otherDaysFils: z.int().nullable(),
  audience: Audience,
  channel: z.enum(['sms', 'whatsapp', 'email']),
  sendAt: IsoDateTime,
  messageEn: z.string(),
  messageAr: z.string(),
  /** Those of the audience who agreed and can be reached. The owner takes out whom they like. */
  people: z.array(z.object({ id: Id, name: z.string(), language: Language })),
  /** Whether a language model is ready to word it differently. */
  canDraft: z.boolean(),
  approvalConfirmed: z.boolean(),
})
export type AssistantProposal = z.infer<typeof AssistantProposal>

export const AssistantDraft = z.object({
  state: z.enum(['waiting', 'done', 'failed']),
  messageEn: z.string().nullable(),
  messageAr: z.string().nullable(),
})
export type AssistantDraft = z.infer<typeof AssistantDraft>

export const CampaignInput = z.object({
  name: Name,
  audience: Audience,
  channel: z.enum(['sms', 'whatsapp', 'email', 'app']),
  messageEn: short(600).min(1),
  messageAr: short(600).min(1),
  sendAt: IsoDateTime,
  /** What the owner asked the assistant for. */
  goal: short(300).nullish(),
  /** Only these of the audience: the people the owner approved. Left out, the whole audience. */
  guestIds: z.array(Id).min(1).max(2_000).nullish(),
  /** This share is left unwritten, to count what the message brought against them. */
  holdoutPercent: z.int().min(0).max(50).nullish(),
})
export type CampaignInput = z.infer<typeof CampaignInput>
export const Campaign = CampaignInput.extend({
  id: Id,
  status: z.enum(['scheduled', 'prepared', 'cancelled']),
  createdBy: z.string().nullable(),
  recipients: z.int(),
  sent: z.int(),
  /** Visits and spend by recipients in the seven days after. */
  visits: z.int(),
  spendFils: z.int(),
  /** Those written to beside those held back, over the same seven days. Null when nobody was held back. */
  comparison: z
    .object({
      written: z.int(),
      writtenCame: z.int(),
      writtenSpendFils: z.int(),
      held: z.int(),
      heldCame: z.int(),
      heldSpendFils: z.int(),
      /** False while the seven days are still running. */
      complete: z.boolean(),
    })
    .nullable(),
})
export type Campaign = z.infer<typeof Campaign>

export const MarketingSettings = z.object({
  /** Messages are only sent between these times, UAE. */
  from: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  to: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  maxPerWeek: z.int().min(1).max(7),
  /** The owner confirmed the approvals telemarketing needs. Campaigns wait for this. */
  approvalConfirmed: z.boolean(),
})
export type MarketingSettings = z.infer<typeof MarketingSettings>

export const Feedback = z.object({
  id: Id,
  branchId: Id,
  guestId: Id.nullable(),
  guestName: z.string().nullable(),
  rating: z.int(),
  comment: z.string().nullable(),
  source: z.string(),
  at: IsoDateTime,
  handledNote: z.string().nullable(),
  handledBy: z.string().nullable(),
  handledAt: IsoDateTime.nullable(),
  /** Credit put on the guest's account to make up for the visit. */
  offerFils: z.int().nullable(),
  /** A review on a public site, which can be answered there. */
  public: z.boolean(),
  authorName: z.string().nullable(),
  /** The answer that stands ready for a person to read, change and approve. */
  suggestion: z.string().nullable(),
  replyText: z.string().nullable(),
  replyBy: z.string().nullable(),
  replyApprovedAt: IsoDateTime.nullable(),
  /** Null while it is on its way. */
  replySentAt: IsoDateTime.nullable(),
  replyProblem: z.string().nullable(),
  /** For a complaint of our own guest: who has it, by when, what it cost and what the guest said afterwards. */
  complaint: z
    .object({
      inChargeId: Id.nullable(),
      inChargeName: z.string().nullable(),
      dueAt: IsoDateTime.nullable(),
      overdue: z.boolean(),
      otherCostFils: z.int(),
      askOk: z.boolean(),
      askedAt: IsoDateTime.nullable(),
      answer: z.enum(['yes', 'no']).nullable(),
      answerComment: z.string().nullable(),
    })
    .nullable()
    .default(null),
  /** Whether there is a phone number to ask on afterwards. */
  canAsk: z.boolean().default(false),
})
export type Feedback = z.infer<typeof Feedback>

export const ReviewSettings = z.object({
  provider: z.string().nullable(),
  values: ConnectorValues,
  /** The secrets already saved, by name. */
  saved: z.array(z.string()),
  companies: z.array(ConnectorInfo),
  fetchedAt: IsoDateTime.nullable(),
  /** The site could not be read last time. */
  problem: z.string().nullable(),
})
export type ReviewSettings = z.infer<typeof ReviewSettings>

export const ImportRow = z.object({
  name: short(200),
  phone: short(40).nullish(),
  email: short(200).nullish(),
  /** DD/MM, DD/MM/YYYY or YYYY-MM-DD. */
  birthday: short(20).nullish(),
  language: short(20).nullish(),
  tags: short(300).nullish(),
  note: short(1000).nullish(),
  companyName: short(200).nullish(),
  marketing: short(10).nullish(),
})
export type ImportRow = z.infer<typeof ImportRow>
export const GuestImportResult = z.object({
  rows: z.array(
    z.object({
      row: z.int(),
      outcome: z.enum(['new', 'update', 'skip']),
      problem: z.enum(['no_name', 'bad_phone', 'duplicate_in_file', 'bad_email', 'bad_birthday']).nullable(),
      name: z.string(),
    }),
  ),
  created: z.int(),
  updated: z.int(),
  skipped: z.int(),
})
export type GuestImportResult = z.infer<typeof GuestImportResult>

export const ExportRow = z.object({
  regularNumber: z.string(),
  name: z.string(),
  phones: z.string(),
  email: z.string().nullable(),
  birthday: z.string().nullable(),
  language: z.string(),
  tags: z.string(),
  companyName: z.string().nullable(),
  note: z.string().nullable(),
  marketing: z.string(),
  visits: z.int(),
  lastVisit: IsoDate.nullable(),
  totalFils: z.int(),
  monthlyFils: z.int(),
})
export type ExportRow = z.infer<typeof ExportRow>

export const MergePreview = z.object({
  from: GuestSummary,
  into: GuestSummary,
  visits: z.int(),
  totalFils: z.int(),
  points: z.int(),
  phones: z.array(z.string()),
  /** Both have allergies recorded; the result keeps every one of them. */
  allergies: z.int(),
})
export type MergePreview = z.infer<typeof MergePreview>

const Search = z.object({ q: z.string().trim().max(80).default('') })

/* Coffee and meal plans: a month at a time, each month a prepaid pass. */

export const MealPlanInput = z.object({
  name: Name,
  nameAr: optional(120),
  priceFils: z.int().min(100).max(10_000_000),
  /** How many times a month it can be used. */
  uses: z.int().min(1).max(1000),
  menuItemIds: z.array(Id).min(1).max(200),
  active: z.boolean().default(true),
})
export const MealPlan = MealPlanInput.extend({ id: Id })
export type MealPlan = z.infer<typeof MealPlan>

export const SubscriptionStatus = z.enum(['active', 'paused', 'ended'])
export const GuestSubscription = z.object({
  id: Id,
  /** The secret part of the guest's own link. */
  token: z.string(),
  guestName: z.string(),
  plan: z.string(),
  planAr: z.string().nullable(),
  priceFils: z.int(),
  status: SubscriptionStatus,
  periodEnd: IsoDate,
  usesLeft: z.int(),
  /** The next month can be paid now. */
  due: z.boolean(),
  /** Since when it waits for its money, the grace days being over. */
  unpaidSince: IsoDate.nullable().optional(),
  /** Messages sent about the month that is ending. */
  reminded: z.int().optional(),
})
export type GuestSubscription = z.infer<typeof GuestSubscription>
export const MySubscription = z.object({
  venue: z.string(),
  name: z.string(),
  plan: z.string(),
  planAr: z.string().nullable(),
  status: SubscriptionStatus,
  periodEnd: IsoDate,
  usesLeft: z.int(),
  /** It waits for its money: paying the next month is the way on. */
  unpaid: z.boolean().optional(),
})
export type MySubscription = z.infer<typeof MySubscription>

export const RenewalRules = z.object({
  /** The guest is sent their own link when a month is due, and reminded twice. */
  send: z.boolean(),
  /** Days after the month's end before the plan waits for its money. */
  graceDays: z.int().min(0).max(30),
})
export type RenewalRules = z.infer<typeof RenewalRules>

export const PauseRules = z.object({
  /** A pause lasts at least this many days before it can be taken up again. */
  minDays: z.int().min(0).max(90),
  /** Pauses of one subscription in twelve months. */
  perYear: z.int().min(0).max(52),
})
export type PauseRules = z.infer<typeof PauseRules>

export const guestsApi = {
  list: endpoint({
    method: 'GET',
    path: '/guests',
    summary: 'Search and browse guests',
    access: 'guests.view',
    query: Page.extend({
      q: z.string().trim().max(80).optional(),
      segment: ReadySegment.optional(),
      segmentId: Id.optional(),
      sort: z.enum(['recent', 'name', 'spend', 'visits']).default('recent'),
    }),
    response: paged(GuestSummary).extend({ total: z.int() }),
  }),
  lookup: endpoint({
    method: 'GET',
    path: '/guests/lookup',
    summary: 'Find a guest by regular number, phone or name, to serve them',
    access: 'guests.find',
    query: Search,
    response: z.array(GuestCard),
  }),
  get: endpoint({
    method: 'GET',
    path: '/guests/:id',
    summary: 'One guest profile',
    access: 'guests.view',
    params: IdParams,
    response: GuestProfile,
  }),
  create: endpoint({
    method: 'POST',
    path: '/guests',
    summary: 'Add a guest',
    access: 'guests.edit',
    body: GuestInput,
    response: z.object({ id: Id, regularNumber: z.string() }),
  }),
  update: endpoint({
    method: 'PUT',
    path: '/guests/:id',
    summary: 'Change a guest',
    access: 'guests.edit',
    params: IdParams,
    body: GuestInput,
    response: Ok,
  }),
  setAllergies: endpoint({
    method: 'PUT',
    path: '/guests/:id/allergies',
    summary: 'Record allergies, with the consent of the guest',
    access: 'guests.health',
    params: IdParams,
    body: z.object({ allergies: AllergyList, consent: z.boolean() }),
    response: Ok,
  }),
  setMarketing: endpoint({
    method: 'PUT',
    path: '/guests/:id/marketing',
    summary: 'Record which channels the guest agreed to',
    access: 'guests.edit',
    params: IdParams,
    body: z.object({ channels: z.array(MarketingChannel) }),
    response: Ok,
  }),
  setStatus: endpoint({
    method: 'PUT',
    path: '/guests/:id/status',
    summary: 'Mark as VIP or block with a reason',
    access: 'guests.block',
    params: IdParams,
    body: z.object({ vip: z.boolean(), blockedReason: short(300).min(3).nullable() }),
    response: Ok,
  }),

  slipping: endpoint({
    method: 'GET',
    path: '/guests/slipping',
    summary: 'Regulars who have not come when they usually would',
    access: 'guests.view',
    query: z.object({ show: z.enum(['open', 'returned']).default('open') }),
    response: z.object({ items: z.array(SlippingGuest), contacted: z.int(), returned: z.int() }),
  }),
  recordSlipAction: endpoint({
    method: 'POST',
    path: '/guests/slipping/:id',
    summary: 'Note what was done about a missing regular',
    access: 'guests.view',
    params: IdParams,
    body: z.object({ action: SlipAction, note: optional(500) }),
    response: Ok,
  }),
  rhythmSettings: endpoint({
    method: 'GET',
    path: '/guests/settings/rhythm',
    summary: 'When a regular counts as missing',
    access: 'guests.view',
    response: RhythmSettings,
  }),
  saveRhythmSettings: endpoint({
    method: 'PUT',
    path: '/guests/settings/rhythm',
    summary: 'Change when a regular counts as missing',
    access: 'guests.marketing',
    wholeCompany: true,
    body: RhythmSettings,
    response: Ok,
  }),
  today: endpoint({
    method: 'GET',
    path: '/guests/today',
    summary: 'Regulars in the house now and expected today',
    access: 'guests.view',
    scope: 'branch',
    response: z.array(TodayGuest),
  }),

  loyalty: endpoint({
    method: 'GET',
    path: '/guests/:id/loyalty',
    summary: 'Points, stamps and rewards of one guest',
    access: 'guests.view',
    params: IdParams,
    response: z.object({ state: LoyaltyState, history: z.array(LoyaltyEntry) }),
  }),
  loyaltySetup: endpoint({
    method: 'GET',
    path: '/guests/loyalty/setup',
    summary: 'The loyalty programme, its rewards and what is owed to guests',
    access: 'guests.loyalty',
    response: z.object({
      settings: LoyaltySettings,
      rewards: z.array(Reward),
      liability: Liability,
      /** Friends brought and rewarded, and the money off given for them. */
      referrals: ReferralSummary.default({ rewarded: 0, givenFils: 0 }),
    }),
  }),
  saveLoyaltySettings: endpoint({
    method: 'PUT',
    path: '/guests/loyalty/settings',
    summary: 'Change how points are earned',
    access: 'guests.loyalty',
    wholeCompany: true,
    body: LoyaltySettings,
    response: Ok,
  }),
  saveReward: endpoint({
    method: 'PUT',
    path: '/guests/loyalty/rewards/:id',
    summary: 'Add or change a reward',
    access: 'guests.loyalty',
    wholeCompany: true,
    params: IdParams,
    body: RewardInput,
    response: Ok,
  }),
  adjustLoyalty: endpoint({
    method: 'POST',
    path: '/guests/:id/loyalty',
    summary: 'Correct points or stamps, with a reason',
    access: 'guests.loyalty',
    wholeCompany: true,
    params: IdParams,
    body: z.object({
      rewardId: Id.nullish(),
      amount: z
        .int()
        .min(-1_000_000)
        .max(1_000_000)
        .refine((n) => n !== 0, 'not_zero'),
      reason: short(300).min(3),
    }),
    response: Ok,
  }),

  listValue: endpoint({
    method: 'GET',
    path: '/guests/credit',
    summary: 'Gift cards, passes and store credit',
    access: 'guests.credit',
    query: z.object({ guestId: Id.optional() }),
    response: z.array(ValueAccount),
  }),
  issueValue: endpoint({
    method: 'POST',
    path: '/guests/credit',
    summary: 'Issue a gift card, pass or store credit. The code is shown once',
    access: 'guests.credit',
    secret: true,
    body: IssueValue,
    response: z.object({ id: Id, code: z.string() }),
  }),
  checkValue: endpoint({
    method: 'POST',
    path: '/guests/credit/check',
    summary: 'Balance of a code',
    access: 'guests.find',
    body: z.object({ code: short(40).min(4) }),
    response: z.object({
      kind: ValueKind,
      balance: z.int(),
      expiresOn: IsoDate.nullable(),
      expired: z.boolean(),
      label: z.string().nullable(),
    }),
  }),

  segments: endpoint({
    method: 'GET',
    path: '/guests/segments',
    summary: 'Ready-made and own groups of guests, with how many are in each',
    access: 'guests.marketing',
    only: 'cloud',
    response: z.object({
      ready: z.array(z.object({ key: ReadySegment, count: z.int() })),
      own: z.array(z.object({ id: Id, name: z.string(), rules: z.array(SegmentRule), count: z.int() })),
    }),
  }),
  countSegment: endpoint({
    method: 'POST',
    path: '/guests/segments/count',
    summary: 'How many guests match these conditions, and how many may be messaged',
    access: 'guests.marketing',
    only: 'cloud',
    body: z.object({ audience: Audience, channel: z.enum(['sms', 'whatsapp', 'email', 'app']).optional() }),
    response: z.object({ count: z.int(), reachable: z.int() }),
  }),
  saveSegment: endpoint({
    method: 'PUT',
    path: '/guests/segments/:id',
    summary: 'Save a group of guests',
    access: 'guests.marketing',
    wholeCompany: true,
    only: 'cloud',
    params: IdParams,
    body: z.object({ name: Name, rules: z.array(SegmentRule).min(1).max(8) }),
    response: Ok,
  }),
  campaigns: endpoint({
    method: 'GET',
    path: '/guests/campaigns',
    summary: 'Campaigns and what they brought',
    access: 'guests.marketing',
    only: 'cloud',
    response: z.object({ items: z.array(Campaign), settings: MarketingSettings }),
  }),
  assistantPropose: endpoint({
    method: 'POST',
    path: '/guests/assistant',
    summary: 'Propose whom to write to, what and when, from one sentence',
    access: 'guests.marketing',
    wholeCompany: true,
    only: 'cloud',
    body: z.object({
      goal: short(300).min(2),
      channel: z.enum(['sms', 'whatsapp', 'email']).optional(),
    }),
    response: AssistantProposal,
  }),
  assistantDraft: endpoint({
    method: 'POST',
    path: '/guests/assistant/drafts',
    summary: 'Ask the language model to word the message',
    access: 'guests.marketing',
    wholeCompany: true,
    only: 'cloud',
    body: z.object({ goal: short(300).min(2), offer: short(200).optional() }),
    response: z.object({ id: Id }),
  }),
  assistantDraftState: endpoint({
    method: 'GET',
    path: '/guests/assistant/drafts/:id',
    summary: 'How the wording asked for is coming along',
    access: 'guests.marketing',
    wholeCompany: true,
    only: 'cloud',
    params: IdParams,
    response: AssistantDraft,
  }),
  createCampaign: endpoint({
    method: 'POST',
    path: '/guests/campaigns',
    summary: 'Schedule a campaign, after the legal checks',
    access: 'guests.marketing',
    wholeCompany: true,
    only: 'cloud',
    body: CampaignInput,
    response: z.object({ id: Id }),
  }),
  cancelCampaign: endpoint({
    method: 'POST',
    path: '/guests/campaigns/:id/cancel',
    summary: 'Stop messages not yet sent',
    access: 'guests.marketing',
    wholeCompany: true,
    only: 'cloud',
    params: IdParams,
    response: Ok,
  }),
  campaignAudience: endpoint({
    method: 'GET',
    path: '/guests/campaigns/:id/audience',
    summary: 'Download the people and messages of a campaign',
    access: 'guests.export',
    wholeCompany: true,
    only: 'cloud',
    params: IdParams,
    response: z.array(z.object({ address: z.string(), language: Language, body: z.string() })),
  }),
  saveMarketingSettings: endpoint({
    method: 'PUT',
    path: '/guests/settings/marketing',
    summary: 'Sending hours, frequency and approval',
    access: 'guests.marketing',
    wholeCompany: true,
    only: 'cloud',
    body: MarketingSettings,
    response: Ok,
  }),

  feedback: endpoint({
    method: 'GET',
    path: '/guests/feedback',
    summary: 'What guests said',
    access: 'guests.view',
    query: z.object({ show: z.enum(['open', 'all']).default('open') }),
    response: z.object({
      items: z.array(Feedback),
      average: z.number().nullable(),
      count: z.int(),
    }),
  }),
  addFeedback: endpoint({
    method: 'POST',
    path: '/guests/feedback',
    summary: 'Write down what a guest said',
    access: 'guests.edit',
    scope: 'branch',
    body: z.object({
      guestId: Id.nullish(),
      rating: z.int().min(1).max(5),
      comment: optional(1000),
    }),
    response: Ok,
  }),
  reviewSettings: endpoint({
    method: 'GET',
    path: '/guests/reviews/account',
    summary: 'The review site this branch is connected to',
    access: 'identity.manage_company',
    scope: 'branch',
    only: 'cloud',
    response: ReviewSettings,
  }),
  saveReviewAccount: endpoint({
    method: 'PUT',
    path: '/guests/reviews/account',
    summary: 'Connect or remove a review site',
    access: 'identity.manage_company',
    scope: 'branch',
    only: 'cloud',
    secret: true,
    body: z.object({ provider: z.string().max(40).nullable(), fields: ConnectorValues.default({}) }),
    response: Ok,
  }),
  fetchReviews: endpoint({
    method: 'POST',
    path: '/guests/reviews/fetch',
    summary: 'Read the newest public reviews now',
    access: 'guests.edit',
    scope: 'branch',
    only: 'cloud',
    response: Ok,
  }),
  draftReviewReply: endpoint({
    method: 'POST',
    path: '/guests/feedback/:id/draft',
    summary: 'Ask the assistant for an answer to a review',
    access: 'guests.edit',
    params: IdParams,
    response: Ok,
  }),
  replyToReview: endpoint({
    method: 'POST',
    path: '/guests/feedback/:id/reply',
    summary: 'Approve the answer to a public review',
    access: 'guests.edit',
    params: IdParams,
    body: z.object({ text: short(1500).min(2) }),
    response: Ok,
  }),
  handleFeedback: endpoint({
    method: 'POST',
    path: '/guests/feedback/:id',
    summary: 'Note how a complaint was answered',
    access: 'guests.view',
    params: IdParams,
    body: z.object({
      note: short(500).min(3),
      /** Credit for the guest's next visit. Needs the right to issue credit. */
      offerFils: z.int().min(100).max(1_000_000).optional(),
      /** What else it cost, such as food given away. */
      costFils: z.int().min(0).max(10_000_000).optional(),
      /** The guest agreed to one message asking whether it was put right. */
      askOk: z.boolean().optional(),
      /** Something promised for a next visit, written into the promise book. */
      promise: z.string().trim().min(3).max(200).optional(),
    }),
    response: Ok,
  }),

  privacyExport: endpoint({
    method: 'GET',
    path: '/guests/:id/export',
    summary: 'Everything kept about one person',
    access: 'guests.privacy',
    wholeCompany: true,
    only: 'cloud',
    params: IdParams,
    response: z.record(z.string(), z.unknown()),
  }),
  erase: endpoint({
    method: 'POST',
    path: '/guests/:id/erase',
    summary: 'Forget a person. Invoices stay',
    access: 'guests.privacy',
    wholeCompany: true,
    only: 'cloud',
    params: IdParams,
    response: Ok,
  }),
  duplicates: endpoint({
    method: 'GET',
    path: '/guests/duplicates',
    summary: 'Profiles that look like the same person',
    access: 'guests.privacy',
    wholeCompany: true,
    only: 'cloud',
    response: z.array(
      z.object({
        reason: z.enum(['name', 'email']),
        guests: z.array(GuestSummary).min(2),
      }),
    ),
  }),
  mergePreview: endpoint({
    method: 'GET',
    path: '/guests/merge',
    summary: 'What merging two profiles would do',
    access: 'guests.privacy',
    wholeCompany: true,
    only: 'cloud',
    query: z.object({ fromId: Id, intoId: Id }),
    response: MergePreview,
  }),
  merge: endpoint({
    method: 'POST',
    path: '/guests/merge',
    summary: 'Make two profiles one',
    access: 'guests.privacy',
    wholeCompany: true,
    only: 'cloud',
    body: z.object({ fromId: Id, intoId: Id }),
    response: Ok,
  }),
  importRows: endpoint({
    method: 'POST',
    path: '/guests/import',
    summary: 'Check or import rows of a guest list',
    access: 'guests.import',
    wholeCompany: true,
    body: z.object({
      rows: z.array(ImportRow).min(1).max(1000),
      /** Only say what would happen. */
      preview: z.boolean(),
      /** The people in the file agreed to receive offers where the file says so. */
      consentConfirmed: z.boolean().default(false),
    }),
    response: GuestImportResult,
  }),
  exportList: endpoint({
    method: 'POST',
    path: '/guests/export',
    summary: 'The whole guest list, for a file. Logged',
    access: 'guests.export',
    wholeCompany: true,
    only: 'cloud',
    secret: true,
    response: z.array(ExportRow),
  }),
  joinLinks: endpoint({
    method: 'GET',
    path: '/guests/join-links',
    summary: 'The sign-up address of each branch, for receipts and table cards',
    access: 'guests.view',
    response: z.array(z.object({ branchId: Id, code: z.string(), joinUrl: z.string(), rateUrl: z.string() })),
  }),

  // Pages that guests open themselves.
  joinInfo: endpoint({
    method: 'GET',
    path: '/guest/join/:code',
    summary: 'What the sign-up page shows',
    access: 'public',
    limit: { max: 300, minutes: 5 },
    params: z.object({ code: short(20) }),
    response: z.object({
      name: z.string(),
      branch: z.string(),
      branchAr: z.string().nullable(),
      brand: GuestBrand,
      /** What bringing a friend gives, where the venue rewards that. */
      referral: z
        .object({ referrerFils: z.int(), friendFils: z.int(), minBillFils: z.int() })
        .nullable()
        .default(null),
    }),
  }),
  join: endpoint({
    method: 'POST',
    path: '/guest/join/:code',
    summary: 'A guest signs up. The answer never says whether the number was known',
    access: 'public',
    limit: { max: 40, minutes: 60 },
    secret: true,
    params: z.object({ code: short(20) }),
    body: z.object({
      name: Name,
      phone: Phone,
      language: Language,
      channels: z.array(z.enum(['whatsapp', 'sms'])).default([]),
      /** Left empty by people, filled in by robots. */
      website: short(100).default(''),
      /** From a member's own link. */
      friend: short(40).optional(),
    }),
    /** confirm: a code was sent, and offers only count once it is entered. It says nothing about the number. */
    response: Ok.extend({ confirm: z.boolean().optional(), testCode: z.string().optional() }),
  }),
  confirmJoin: endpoint({
    method: 'POST',
    path: '/guest/join/:code/confirm',
    summary: 'A guest enters the code sent to their number, and agrees to offers with that',
    access: 'public',
    limit: { max: 40, minutes: 60 },
    secret: true,
    params: z.object({ code: short(20) }),
    body: z.object({
      phone: Phone,
      code: z
        .string()
        .trim()
        .regex(/^\d{6}$/),
    }),
    /** The member card for the phone's wallet, once the number is proven. */
    response: z.object({
      confirmed: z.boolean(),
      wallet: WalletLinks.optional(),
      /** The member's own link to give a friend, where the venue rewards that. */
      friendUrl: z.string().optional(),
    }),
  }),
  guestFeedback: endpoint({
    method: 'POST',
    path: '/guest/feedback/:code',
    summary: 'A guest rates their visit',
    access: 'public',
    limit: { max: 40, minutes: 60 },
    secret: true,
    params: z.object({ code: short(20) }),
    body: z.object({
      rating: z.int().min(1).max(5),
      comment: optional(1000),
      phone: optional(30),
      website: short(100).default(''),
    }),
    response: Ok,
  }),
  unsubscribe: endpoint({
    method: 'POST',
    path: '/guest/unsubscribe/:token',
    summary: 'Stop all offers',
    access: 'public',
    limit: { max: 40, minutes: 60 },
    params: z.object({ token: short(60) }),
    response: Ok,
  }),
  mealPlans: endpoint({
    method: 'GET',
    path: '/guests/meal-plans',
    summary: 'Coffee and meal plans on offer',
    access: 'payments.take',
    response: z.array(MealPlan),
  }),
  saveMealPlan: endpoint({
    method: 'PUT',
    path: '/guests/meal-plans/:id',
    summary: 'Add or change a coffee or meal plan',
    access: 'guests.credit',
    // A plan is sold in every branch.
    wholeCompany: true,
    params: IdParams,
    body: MealPlanInput,
    response: Ok,
  }),
  renewalRules: endpoint({
    method: 'GET',
    path: '/guests/renewal-rules',
    summary: 'Whether a due plan month is asked for by itself, and how long it may stay unpaid',
    access: 'payments.take',
    response: RenewalRules,
  }),
  saveRenewalRules: endpoint({
    method: 'PUT',
    path: '/guests/renewal-rules',
    summary: 'Change how a due plan month is asked for',
    access: 'guests.credit',
    wholeCompany: true,
    body: RenewalRules,
    response: Ok,
  }),
  pauseRules: endpoint({
    method: 'GET',
    path: '/guests/pause-rules',
    summary: 'How short and how often a subscription may pause',
    access: 'payments.take',
    response: PauseRules,
  }),
  savePauseRules: endpoint({
    method: 'PUT',
    path: '/guests/pause-rules',
    summary: 'Change how short and how often a subscription may pause',
    access: 'guests.credit',
    wholeCompany: true,
    body: PauseRules,
    response: Ok,
  }),
  subscriptions: endpoint({
    method: 'GET',
    path: '/guests/subscriptions',
    summary: 'Who subscribes, and what is due',
    access: 'payments.take',
    response: z.array(GuestSubscription),
  }),
  setSubscription: endpoint({
    method: 'POST',
    path: '/guests/subscriptions/:id',
    summary: 'Pause, resume or end a subscription',
    access: 'payments.take',
    scope: 'branch',
    params: IdParams,
    body: z.object({ action: z.enum(['pause', 'resume', 'end']) }),
    response: Ok,
  }),
  mySubscription: endpoint({
    method: 'GET',
    path: '/guest/meal-plan/:token',
    summary: 'A guest looks at their own subscription',
    access: 'public',
    limit: { max: 60, minutes: 60 },
    params: z.object({ token: short(60) }),
    response: MySubscription,
  }),
  myPlanWallet: endpoint({
    method: 'GET',
    path: '/guest/meal-plan/:token/wallet',
    summary: 'A subscription as a card for the guest’s wallet',
    access: 'public',
    limit: { max: 60, minutes: 60 },
    secret: true,
    params: z.object({ token: short(60) }),
    response: WalletLinks,
  }),
  changeSubscription: endpoint({
    method: 'POST',
    path: '/guest/meal-plan/:token',
    summary: 'A guest pauses, resumes or ends it',
    access: 'public',
    limit: { max: 20, minutes: 60 },
    params: z.object({ token: short(60) }),
    body: z.object({ action: z.enum(['pause', 'resume', 'end']) }),
    response: Ok,
  }),
}
