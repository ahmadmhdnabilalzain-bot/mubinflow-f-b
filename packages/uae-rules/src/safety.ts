/**
 * Food safety checks, limits, default schedules, incident guidance and the rules for alcohol and shisha.
 * Source: docs/research/02. Temperatures are tenths of a degree Celsius, as in the goods received event.
 */
import type { Emirate, VenueType } from '@mubinflow/contracts'
import type { Text } from './licences.ts'
import { receivingRange } from './receiving.ts'
import type { Confidence, Dated } from './rule.ts'

const t = (en: string, ar: string): Text => ({ en, ar })

export const CHECK_KINDS = [
  'fridge',
  'freezer',
  'hot_holding',
  'cooking',
  'cooling',
  'reheating',
  'delivery',
  'frying_oil',
  'cleaning',
  'staff_health',
  'pest',
  'water_tank',
  'grease_trap',
  'calibration',
  'allergen',
  'holding',
  'thawing',
  'water_tank_inspection',
  'dispatch',
] as const
export type CheckKind = (typeof CHECK_KINDS)[number]

export const EQUIPMENT_KINDS = [
  'fridge',
  'freezer',
  'hot_holding',
  'fryer',
  'thermometer',
  'grease_trap',
  'water_tank',
  'other',
] as const
export type EquipmentKind = (typeof EQUIPMENT_KINDS)[number]

/** The routine check a piece of equipment gets. Others only have service dates. */
export const EQUIPMENT_CHECK: Partial<Record<EquipmentKind, CheckKind>> = {
  fridge: 'fridge',
  freezer: 'freezer',
  hot_holding: 'hot_holding',
  fryer: 'frying_oil',
  thermometer: 'calibration',
  grease_trap: 'grease_trap',
  water_tank: 'water_tank',
}

export interface Limits {
  /** Highest and lowest temperature that passes, in tenths of a degree. */
  maxTenthC?: number | undefined
  minTenthC?: number | undefined
}

export interface CheckRule extends Limits, Dated {
  kind: CheckKind
  name: Text
  /** What the person reads: a temperature, or yes or no. */
  reads: 'temperature' | 'pass' | 'cooling' | 'timer'
  /** Days between checks when it is not a time of day. */
  everyDays?: number
  /** A venue may not check less often than everyDays. Only where the research is sure. */
  everyDaysIsMax?: boolean
}

const R = 'Research 02'
export const CHECK_RULES: Record<CheckKind, CheckRule> = {
  fridge: {
    kind: 'fridge',
    validFrom: '2013-01-01',
    name: t('Fridge temperature', 'درجة حرارة الثلاجة'),
    reads: 'temperature',
    maxTenthC: 50,
    source: `${R} §1.1; Dubai Food Code 2013`,
    confidence: 'official',
  },
  freezer: {
    kind: 'freezer',
    validFrom: '2013-01-01',
    name: t('Freezer temperature', 'درجة حرارة الفريزر'),
    reads: 'temperature',
    maxTenthC: -180,
    source: `${R} §1.1; Dubai Food Code 2013`,
    confidence: 'official',
  },
  hot_holding: {
    kind: 'hot_holding',
    validFrom: '2013-01-01',
    name: t('Hot holding temperature', 'درجة حرارة الحفظ الساخن'),
    reads: 'temperature',
    minTenthC: 600,
    source: `${R} §1.1; Dubai Food Code 2013, checked hourly (FoodWatch)`,
    confidence: 'official',
  },
  cooking: {
    kind: 'cooking',
    validFrom: '2013-01-01',
    name: t('Cooking core temperature', 'درجة حرارة قلب الطعام عند الطهي'),
    reads: 'temperature',
    minTenthC: 750,
    source: `${R} §1.1; Dubai Food Code 2013`,
    confidence: 'official',
  },
  cooling: {
    kind: 'cooling',
    validFrom: '2013-01-01',
    name: t('Cooling cooked food', 'تبريد الطعام المطهو'),
    reads: 'cooling',
    source: `${R} §1.1: 60 to 20°C within 2 hours, then to 5°C within 4 more`,
    confidence: 'official',
  },
  reheating: {
    kind: 'reheating',
    validFrom: '2013-01-01',
    name: t('Reheating core temperature', 'درجة حرارة قلب الطعام عند إعادة التسخين'),
    reads: 'temperature',
    // "Above 75", so 75.0 itself does not pass.
    minTenthC: 751,
    source: `${R} §1.1: above 75°C within 1 hour, never cooled again`,
    confidence: 'official',
  },
  delivery: {
    kind: 'delivery',
    validFrom: '2022-01-01',
    name: t('Delivery received', 'استلام التوريد'),
    reads: 'temperature',
    source: `${R} §1.1; DM GU63`,
    confidence: 'official',
  },
  frying_oil: {
    kind: 'frying_oil',
    validFrom: '2019-01-01',
    name: t('Frying oil', 'زيت القلي'),
    reads: 'pass',
    everyDays: 1,
    source: `${R}: no UAE limit found. Judge colour, smell and smoke, or use your test strip`,
    confidence: 'unclear',
  },
  cleaning: {
    kind: 'cleaning',
    validFrom: '2019-01-01',
    name: t('Cleaning', 'التنظيف'),
    reads: 'pass',
    source: `${R} §3 FS5`,
    confidence: 'official',
  },
  staff_health: {
    kind: 'staff_health',
    validFrom: '2019-01-01',
    name: t('Hand washing and staff health', 'غسل اليدين وصحة العاملين'),
    reads: 'pass',
    source: `${R} §3 FS5: illness and fitness to work`,
    confidence: 'official',
  },
  pest: {
    kind: 'pest',
    validFrom: '2019-01-01',
    name: t('Pest control visit', 'زيارة مكافحة الآفات'),
    reads: 'pass',
    everyDays: 30,
    source: `${R} §2.1: contract required, visit interval not found`,
    confidence: 'unclear',
  },
  water_tank: {
    kind: 'water_tank',
    validFrom: '2019-01-01',
    name: t('Water tank cleaning', 'تنظيف خزان المياه'),
    reads: 'pass',
    everyDays: 180,
    everyDaysIsMax: true,
    source: `${R} §3 FS6; DM GU17`,
    confidence: 'official',
  },
  grease_trap: {
    kind: 'grease_trap',
    validFrom: '2002-01-01',
    name: t('Grease trap cleaning', 'تنظيف مصيدة الشحوم'),
    reads: 'pass',
    everyDays: 14,
    source: `${R} §3 FS7: interval differs between sources`,
    confidence: 'unclear',
  },
  calibration: {
    kind: 'calibration',
    validFrom: '2019-01-01',
    name: t('Thermometer check in iced water', 'معايرة مقياس الحرارة في ماء مثلج'),
    reads: 'temperature',
    maxTenthC: 10,
    minTenthC: -10,
    everyDays: 30,
    source: `${R} §10: tolerance and interval not found, common practice`,
    confidence: 'unclear',
  },
  holding: {
    kind: 'holding',
    validFrom: '2013-01-01',
    name: t('Food out of temperature', 'طعام خارج درجة الحرارة الآمنة'),
    reads: 'timer',
    source: `${R} §1.1; Dubai Food Code 2013: hot food between 5 and 60°C is discarded after 2 hours, cold high-risk food after 4`,
    confidence: 'official',
  },
  thawing: {
    kind: 'thawing',
    validFrom: '2013-01-01',
    name: t('Thawing', 'إذابة الثلج'),
    reads: 'timer',
    source: `${R} §1.1: thaw in the fridge or in cold water and cook within 72 hours. The Arabic text was garbled, so check with the authority`,
    confidence: 'unclear',
  },
  water_tank_inspection: {
    kind: 'water_tank_inspection',
    validFrom: '2019-01-01',
    name: t('Water tank monthly inspection', 'الفحص الشهري لخزان المياه'),
    reads: 'pass',
    everyDays: 30,
    everyDaysIsMax: true,
    source: `${R} §3 FS6; DM GU17: tanks are inspected monthly`,
    confidence: 'official',
  },
  dispatch: {
    kind: 'dispatch',
    validFrom: '2022-01-01',
    name: t('Food sent out for delivery', 'طعام مُرسل للتوصيل'),
    reads: 'temperature',
    source: `${R} §1.1: delivery transit hot 60°C or more, cold 5°C or less; DM GU63`,
    confidence: 'official',
  },
  allergen: {
    kind: 'allergen',
    validFrom: '2013-01-01',
    name: t('Allergen separation', 'فصل مسببات الحساسية'),
    reads: 'pass',
    source: `${R} §3.1 M2, M3`,
    confidence: 'official',
  },
}

const FOOD_CODE = {
  validFrom: '2013-01-01',
  source: 'Dubai Municipality Food Code 2013 (research 02, §1.1)',
  confidence: 'official' as Confidence,
}

/** Abu Dhabi guidance uses a 63°C danger zone. */
export const HOT_HOLDING_AUH = {
  minTenthC: 630,
  validFrom: '2012-01-01',
  source: 'ADAFSA Code of Practice 22 of 2012 (research 02, §1.1)',
  confidence: 'reported' as Confidence,
}

/** What the law sets for this emirate, before the venue makes it stricter. */
export function legalLimits(kind: CheckKind, emirate: Emirate): Limits {
  const r = CHECK_RULES[kind]
  if (kind === 'hot_holding' && emirate === 'AUH') return { minTenthC: HOT_HOLDING_AUH.minTenthC }
  return { maxTenthC: r.maxTenthC, minTenthC: r.minTenthC }
}

/** A venue's own limits are used only where they are stricter than the law. */
export function isStricter(own: Limits, legal: Limits): boolean {
  if (own.maxTenthC !== undefined) {
    if (legal.maxTenthC === undefined || own.maxTenthC > legal.maxTenthC) return false
  }
  if (own.minTenthC !== undefined) {
    if (legal.minTenthC === undefined || own.minTenthC < legal.minTenthC) return false
  }
  return true
}

export function limitsFor(kind: CheckKind, emirate: Emirate, own?: Limits): Limits {
  const legal = legalLimits(kind, emirate)
  // A limit saved before the law tightened never loosens it.
  return {
    maxTenthC:
      legal.maxTenthC === undefined
        ? undefined
        : Math.min(legal.maxTenthC, own?.maxTenthC ?? legal.maxTenthC),
    minTenthC:
      legal.minTenthC === undefined
        ? undefined
        : Math.max(legal.minTenthC, own?.minTenthC ?? legal.minTenthC),
  }
}

export type Storage = 'chilled' | 'frozen' | 'hot' | 'ambient'

/** What goods and food in transit must arrive at. Sharjah also has a lower bound for chilled food. */
export function deliveryLimits(storage: Storage, emirate?: Emirate): Limits {
  if (storage === 'chilled' || storage === 'frozen')
    return receivingRange(storage, '9999-12-31', emirate) ?? {}
  if (storage === 'hot') return { minTenthC: CHECK_RULES.hot_holding.minTenthC }
  return {}
}

export function outside(tenthC: number, limits: Limits): 'too_warm' | 'too_cold' | null {
  if (limits.maxTenthC !== undefined && tenthC > limits.maxTenthC) return 'too_warm'
  if (limits.minTenthC !== undefined && tenthC < limits.minTenthC) return 'too_cold'
  return null
}

/** Cooling is timed from the start. made_at_room_temperature has one target instead of two. */
export const COOLING = {
  stage: { maxTenthC: 200, withinMinutes: 120 },
  end: { maxTenthC: 50, withinMinutes: 360 },
  roomFood: { maxTenthC: 50, withinMinutes: 240 },
  ...FOOD_CODE,
}
export const REHEATING = { withinMinutes: 60, ...FOOD_CODE }
export const REHEAT_WITHIN_MINUTES = REHEATING.withinMinutes
/** How the software asks, not a figure of the law: a failed temperature is checked again after this. */
export const RECHECK_MINUTES = 30
/** Also the software's own: a timed check counts as missed this long after its time. */
export const GRACE_MINUTES = 120

export const FOOD_RECORDS = {
  years: 5,
  validFrom: '2017-01-01',
  source: 'Cabinet Resolution 26/2017 for traceability; 5 years as the default elsewhere (research 02, §1.2)',
  confidence: 'reported' as Confidence,
}
export const FOOD_RECORD_YEARS = FOOD_RECORDS.years

/**
 * How long food may be outside temperature control before it is thrown away. Dubai Food Code 2013,
 * research 02 §1.1. Between 5 and 60°C: hot food 2 hours, cold high-risk food 4 hours.
 */
export const OUT_OF_CONTROL = {
  hot: { withinMinutes: 120 },
  chilled: { withinMinutes: 240 },
  validFrom: '2013-01-01',
  source: 'Dubai Municipality Food Code 2013 (research 02, §1.1)',
  confidence: 'official' as Confidence,
}

/** Thawed food is cooked within this. The research is unsure, so a venue's own figure may replace it. */
export const THAWING = {
  cookWithinHours: 72,
  validFrom: '2013-01-01',
  source: 'Dubai Municipality Food Code 2013, unclear wording (research 02, §1.1)',
  confidence: 'unclear' as Confidence,
}

/**
 * Food on its way to a guest is out no longer than this, unless the box or bag actively keeps it hot or cold.
 * Dubai Municipality guide GU63, research 02 §1.1.
 */
export const DELIVERY_TRANSIT = {
  maxMinutes: 30,
  emirates: ['DXB'] as readonly Emirate[],
  validFrom: '2022-01-01',
  source: 'Dubai Municipality GU63 (research 02, §1.1)',
  confidence: 'official' as Confidence,
}

/** Whether a delivery that has been out this long is past the rule. */
export const deliveryOverTime = (emirate: Emirate, minutes: number, activelyControlled: boolean): boolean =>
  !activelyControlled && DELIVERY_TRANSIT.emirates.includes(emirate) && minutes > DELIVERY_TRANSIT.maxMinutes

/** Chilled ready-to-eat food kept longer than this carries a use-by time. Dubai Food Code 2013. */
export const CHILLED_LABEL = { afterHours: 6, ...FOOD_CODE }

// ----- Default schedules by kind of venue -----

const LATE: readonly VenueType[] = ['bar', 'lounge', 'nightclub', 'shisha']

export function serviceHours(venues: readonly VenueType[]): { open: string; close: string } {
  if (venues.every((v) => LATE.includes(v))) return { open: '17:00', close: '02:00' }
  if (venues.includes('bakery')) return { open: '05:00', close: '21:00' }
  if (venues.includes('cafe')) return { open: '07:00', close: '22:00' }
  return { open: '10:00', close: '23:00' }
}

const hhmm = (minutes: number) =>
  `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))

/** Readings a day of each fridge and freezer: "about 4 to 5 temperature records a day" (FoodWatch). */
export const COLD_READINGS_A_DAY = {
  count: 4,
  validFrom: '2019-01-01',
  source: `${R} §3 FS3; DM FoodWatch`,
  confidence: 'official' as Confidence,
}

/** Receiving checks a food business in these emirates is expected to record each day. */
export const RECEIVING_CHECKS_A_DAY = {
  count: 4,
  emirates: ['DXB'] as readonly Emirate[],
  validFrom: '2019-01-01',
  source: `${R} §3 FS3; DM FoodWatch`,
  confidence: 'official' as Confidence,
}

/** Times of day for a timed check, UAE time. */
export function defaultTimes(kind: CheckKind, venues: readonly VenueType[]): string[] {
  const { open, close } = serviceHours(venues)
  const start = minutesOf(open)
  const end = minutesOf(close) + (minutesOf(close) <= start ? 1440 : 0)
  if (kind === 'fridge' || kind === 'freezer') {
    const between = COLD_READINGS_A_DAY.count - 1
    return [
      open,
      ...Array.from({ length: between - 1 }, (_, i) =>
        hhmm(Math.round((start + ((end - start) * (i + 1)) / between) / 60) * 60),
      ),
      close,
    ]
  }
  // Hot food is checked every hour for as long as the venue serves.
  if (kind === 'hot_holding') {
    return Array.from({ length: Math.floor((end - start) / 60) + 1 }, (_, i) => hhmm(start + i * 60))
  }
  if (kind === 'staff_health' || kind === 'allergen') return [open]
  return [close]
}

/** Why a venue's own times are not allowed, or null. Fridges at least twice a day, hot holding hourly. */
export function timesProblem(kind: CheckKind, times: readonly string[]): 'too_few' | 'not_hourly' | null {
  if (kind === 'fridge' || kind === 'freezer') return new Set(times).size < 2 ? 'too_few' : null
  if (kind === 'hot_holding') {
    // Times are in service order. A time before the one before it is after midnight.
    const gaps = times
      .slice(1)
      .map((time, i) => (minutesOf(time) - minutesOf(times[i] ?? time) + 1440) % 1440)
    return gaps.some((g) => g > 60) ? 'not_hourly' : null
  }
  return times.length === 0 ? 'too_few' : null
}

export interface CleaningTask {
  key: string
  name: Text
  /** Weekly tasks run on Sunday unless changed. */
  weekly?: boolean
  venues?: readonly VenueType[]
}

export const CLEANING_TASKS: readonly CleaningTask[] = [
  { key: 'opening', name: t('Opening checklist', 'قائمة الافتتاح') },
  { key: 'surfaces', name: t('Food contact surfaces and boards', 'الأسطح وألواح التقطيع') },
  { key: 'floors', name: t('Floors and drains', 'الأرضيات والمصارف') },
  {
    key: 'sinks',
    name: t('Hand wash stations: soap, towels, sanitiser', 'مغاسل اليدين: الصابون والمناشف والمعقم'),
  },
  {
    key: 'equipment',
    name: t('Cooking equipment', 'معدات الطهي'),
    venues: ['restaurant', 'cloud_kitchen', 'hotel_outlet', 'catering', 'food_truck', 'canteen', 'bakery'],
  },
  {
    key: 'coffee',
    name: t('Coffee machine and grinder', 'ماكينة القهوة والمطحنة'),
    venues: ['cafe', 'bakery'],
  },
  {
    key: 'bar',
    name: t('Bar counter, taps and ice machine', 'سطح البار والصنابير وماكينة الثلج'),
    venues: ['bar', 'lounge', 'nightclub', 'beach_club', 'hotel_outlet'],
  },
  {
    key: 'shisha',
    name: t('Shisha hoses, bowls and bases', 'خراطيم الشيشة ورؤوسها وقواعدها'),
    venues: ['shisha', 'lounge'],
  },
  { key: 'bins', name: t('Bins and waste area', 'حاويات ومنطقة النفايات') },
  { key: 'closing', name: t('Closing checklist', 'قائمة الإغلاق') },
  { key: 'fridge_inside', name: t('Inside fridges and freezers', 'داخل الثلاجات والفريزرات'), weekly: true },
  { key: 'hood', name: t('Extraction hood filters', 'فلاتر شفاط المطبخ'), weekly: true },
]

export const cleaningTasksFor = (venues: readonly VenueType[]): CleaningTask[] =>
  CLEANING_TASKS.filter((task) => !task.venues || venues.some((v) => task.venues?.includes(v)))

/** What to do when a check fails, offered as one tap. */
export const CORRECTIVE_ACTIONS: Partial<Record<CheckKind, readonly Text[]>> = (() => {
  const move = t('Moved food to another unit', 'نقلنا الطعام إلى وحدة أخرى')
  const discard = t('Threw the food away', 'تخلصنا من الطعام')
  const engineer = t('Called the technician', 'استدعينا الفني')
  const door = t('Door was open: closed it', 'كان الباب مفتوحاً وأغلقناه')
  const again = t('Cooked or reheated longer', 'أطلنا الطهي أو التسخين')
  const reject = t('Rejected the delivery', 'رفضنا التوريد')
  const redo = t('Cleaned it again', 'أعدنا التنظيف')
  return {
    fridge: [move, door, discard, engineer],
    freezer: [move, door, discard, engineer],
    hot_holding: [t('Reheated above 75°C once', 'أعدنا التسخين فوق 75° مرة واحدة'), discard, engineer],
    cooking: [again, discard],
    cooling: [t('Moved to blast chiller or ice bath', 'نقلناه إلى التبريد السريع أو حمام ثلج'), discard],
    reheating: [again, discard],
    dispatch: [
      t('Reheated before it left', 'أعدنا تسخينه قبل خروجه'),
      t('Packed in a hot or cool box', 'عبأناه في صندوق حافظ للحرارة أو البرودة'),
      discard,
    ],
    delivery: [reject, t('Accepted after checking each item', 'قبلناه بعد فحص كل صنف')],
    frying_oil: [t('Changed the oil', 'غيرنا الزيت'), t('Filtered the oil', 'صفينا الزيت')],
    cleaning: [redo],
    staff_health: [
      t('Sent the person home', 'أعدنا الموظف إلى منزله'),
      t('Moved to work without food', 'نقلناه لعمل لا يلامس الطعام'),
    ],
    pest: [
      t('Called pest control again', 'استدعينا شركة المكافحة مجدداً'),
      t('Removed and covered food', 'أزلنا الطعام وغطيناه'),
    ],
    water_tank: [t('Booked an approved cleaner', 'حجزنا شركة تنظيف معتمدة')],
    grease_trap: [t('Booked the contractor', 'حجزنا المقاول')],
    calibration: [
      t('Replaced the thermometer', 'استبدلنا مقياس الحرارة'),
      t('Adjusted and checked again', 'ضبطناه وفحصناه مجدداً'),
    ],
    allergen: [redo, t('Remade the dish safely', 'أعدنا تحضير الطبق بأمان')],
    holding: [discard],
    thawing: [discard],
    water_tank_inspection: [t('Booked an approved cleaner', 'حجزنا شركة تنظيف معتمدة')],
  }
})()

// ----- Incidents -----

export const INCIDENT_KINDS = [
  'food_poisoning',
  'allergic_reaction',
  'foreign_object',
  'injury',
  'complaint',
] as const
export type IncidentKind = (typeof INCIDENT_KINDS)[number]

export const EMERGENCY_CONTACTS = [
  { number: '998', name: t('Ambulance', 'الإسعاف') },
  { number: '997', name: t('Civil defence (fire)', 'الدفاع المدني (الحريق)') },
  { number: '999', name: t('Police', 'الشرطة') },
] as const

export interface IncidentGuide {
  kind: IncidentKind
  name: Text
  /** In order. */
  steps: readonly Text[]
  facts: readonly { key: string; label: Text }[]
  followUp: readonly Text[]
}

const callAmbulance = t(
  'Ask if they need a doctor. For trouble breathing, fainting or heavy bleeding call 998 now.',
  'اسأل إن كان يحتاج طبيباً. عند صعوبة التنفس أو الإغماء أو النزيف الشديد اتصل بـ 998 فوراً.',
)
const tellManager = t('Tell the manager on duty.', 'أبلغ المدير المناوب.')
const ate = { key: 'ate', label: t('What was eaten or drunk', 'ما تم تناوله أو شربه') }
const when = { key: 'symptoms_since', label: t('When symptoms started', 'متى بدأت الأعراض') }
const care = {
  key: 'medical',
  label: t('Medical care given or sought', 'الرعاية الطبية المقدمة أو المطلوبة'),
}
const witnesses = { key: 'witnesses', label: t('Who saw it', 'من شاهد الحادث') }

export const INCIDENT_GUIDES: Record<IncidentKind, IncidentGuide> = {
  food_poisoning: {
    kind: 'food_poisoning',
    name: t('Suspected food poisoning', 'اشتباه تسمم غذائي'),
    steps: [
      callAmbulance,
      tellManager,
      t(
        'Stop serving the suspected food. Keep a sample, sealed, labelled and chilled.',
        'أوقف تقديم الطعام المشتبه به. احتفظ بعينة محكمة الإغلاق وملصقة ومبردة.',
      ),
      t('Block the batches used (Traceability).', 'احجب الدفعات المستخدمة (التتبع).'),
      t(
        'Check who cooked it and whether anyone on shift was ill.',
        'تحقق ممن طهاه وإن كان أحد في المناوبة مريضاً.',
      ),
      t(
        'Report it to the food safety section of your municipality or ADAFSA.',
        'أبلغ قسم سلامة الأغذية في البلدية أو هيئة أبوظبي للزراعة والسلامة الغذائية.',
      ),
    ],
    facts: [
      ate,
      when,
      { key: 'symptoms', label: t('Symptoms', 'الأعراض') },
      { key: 'others', label: t('Others who ate the same', 'آخرون تناولوا الطعام نفسه') },
      care,
    ],
    followUp: [
      t('Ask the guest how they are the next day.', 'اطمئن على الضيف في اليوم التالي.'),
      t('Check temperature and cooling records for that day.', 'راجع سجلات الحرارة والتبريد لذلك اليوم.'),
      t('Write down the cause and what changed.', 'دوّن السبب وما تم تغييره.'),
    ],
  },
  allergic_reaction: {
    kind: 'allergic_reaction',
    name: t('Allergic reaction', 'رد فعل تحسسي'),
    steps: [
      t(
        'Call 998 at once for swelling of lips or throat, wheezing or fainting. Help them use their own adrenaline pen.',
        'اتصل بـ 998 فوراً عند تورم الشفتين أو الحلق أو الصفير أو الإغماء. ساعده على استخدام قلم الأدرينالين الخاص به.',
      ),
      tellManager,
      t('Keep the dish and the order ticket.', 'احتفظ بالطبق وورقة الطلب.'),
      t('Check the recipe and what was actually put in.', 'راجع الوصفة وما أضيف فعلاً.'),
    ],
    facts: [
      ate,
      { key: 'allergy', label: t('Allergy the guest told us about', 'الحساسية التي أخبرنا بها الضيف') },
      { key: 'told', label: t('Was the allergy on the order?', 'هل كانت الحساسية مسجلة في الطلب؟') },
      when,
      care,
    ],
    followUp: [
      t('Find how the allergen got in and fix the step.', 'حدد كيف وصل مسبب الحساسية وأصلح الخطوة.'),
      t('Correct the menu allergens if wrong.', 'صحح مسببات الحساسية في القائمة إن كانت خاطئة.'),
    ],
  },
  foreign_object: {
    kind: 'foreign_object',
    name: t('Foreign object in food', 'جسم غريب في الطعام'),
    steps: [
      callAmbulance,
      tellManager,
      t('Keep the object and the food. Take photos.', 'احتفظ بالجسم والطعام والتقط صوراً.'),
      t(
        'Check the batch and the equipment it may have come from.',
        'افحص الدفعة والمعدات التي قد يكون مصدرها.',
      ),
    ],
    facts: [ate, { key: 'object', label: t('What was found', 'ما الذي وجد') }, care, witnesses],
    followUp: [
      t('Tell the supplier if it came with the goods.', 'أبلغ المورد إن كان مصدره البضاعة.'),
      t('Remove or repair the source.', 'أزل المصدر أو أصلحه.'),
    ],
  },
  injury: {
    kind: 'injury',
    name: t('Injury', 'إصابة'),
    steps: [
      t('Make the place safe.', 'أمّن المكان.'),
      callAmbulance,
      tellManager,
      t('Write what happened while people remember.', 'دوّن ما حدث والتفاصيل ما تزال حاضرة.'),
      t(
        'For a worker: report it to the Ministry of Human Resources and the health insurer.',
        'للعامل: أبلغ وزارة الموارد البشرية وشركة التأمين الصحي.',
      ),
    ],
    facts: [
      { key: 'who', label: t('Guest or staff', 'ضيف أم موظف') },
      { key: 'where', label: t('Where in the branch', 'مكان الحادث في الفرع') },
      { key: 'injury', label: t('The injury', 'نوع الإصابة') },
      care,
      witnesses,
    ],
    followUp: [
      t('Fix what caused it.', 'عالج سبب الحادث.'),
      t('Keep medical reports.', 'احتفظ بالتقارير الطبية.'),
    ],
  },
  complaint: {
    kind: 'complaint',
    name: t('Complaint about food or service', 'شكوى على الطعام أو الخدمة'),
    steps: [
      t('Listen, apologise and replace or refund if right.', 'استمع واعتذر واستبدل أو أعد المبلغ إن لزم.'),
      tellManager,
      t('Keep the food if the complaint is about safety.', 'احتفظ بالطعام إن كانت الشكوى تتعلق بالسلامة.'),
    ],
    facts: [
      ate,
      { key: 'complaint', label: t('What they said', 'ما قاله الضيف') },
      { key: 'given', label: t('What we did for them', 'ما قدمناه له') },
    ],
    followUp: [
      t(
        'Record the investigation and the action. Keep at least 1 year.',
        'سجل التحقيق والإجراء واحتفظ به سنة على الأقل.',
      ),
    ],
  },
}

// ----- Alcohol and shisha -----

export const SERVING = {
  alcohol: {
    minAge: 21,
    validFrom: '2022-01-02',
    source: `${R} §9 A1, A2; Federal Decree-Law 31 of 2021. RAK is reported as 18 since 2026: 21 until the circular is seen`,
    confidence: 'official' as Confidence,
  },
  shisha: {
    minAge: 18,
    /** Cafés, unless specially licensed. */
    hours: { from: '10:00', to: '00:00' },
    // The research gives the year of the decision, not the day it started.
    validFrom: '2013-01-01',
    source: `${R} §9 S1, S2; Cabinet Decision 24 of 2013, https://uaelegislation.gov.ae/en/legislations/1205/download`,
    confidence: 'reported' as Confidence,
  },
}

export const ID_DOCUMENTS = ['emirates_id', 'passport', 'driving_licence', 'gcc_id', 'none'] as const
/** Fixed reasons only. Nothing about religion, colour, origin or gender may be recorded (Decree-Law 34 of 2023). */
export const REFUSAL_REASONS = ['under_age', 'no_id', 'intoxicated', 'outside_hours', 'outside_area'] as const

/**
 * Cold high-risk food between 5 and 60 °C is thrown away after 4 hours. About the food: a unit reading above this says
 * its food may be.
 */
export const COLD_DISCARD = {
  aboveTenthC: 50,
  minutes: 240,
  from: '2013-01-01',
  source: `${R} §1.1; Dubai Food Code 2013`,
  confidence: 'official',
} as const
