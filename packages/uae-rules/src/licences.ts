/**
 * Every licence, permit, certificate, contract and standing duty a UAE food and beverage branch can have.
 * Source for all of it: docs/research/02-uae-food-safety-licensing-labour-privacy.md.
 * The research read no legal text in full, so anything marked unclear or assumed says "check with the authority".
 */
import type { Emirate, VenueType } from '@mubinflow/contracts'
import type { Confidence, Dated } from './rule.ts'

export interface Text {
  en: string
  ar: string
}
const t = (en: string, ar: string): Text => ({ en, ar })

/** What a branch does that the branch record does not say. Each is one yes or no question. */
export const ACTIVITY_QUESTIONS = [
  'outdoor_seating',
  'entertainment',
  'background_music',
  'events',
  'delivery_riders',
  'online_orders',
  'food_vehicle',
  'central_kitchen',
  'gas',
  'pork',
  'packaged_retail',
  'marketing',
  'tourism_licence',
  'ramadan_daytime',
  'extended_hours',
  'ramadan_display',
] as const
export type ActivityQuestion = (typeof ACTIVITY_QUESTIONS)[number]
export type Activity = ActivityQuestion | 'alcohol' | 'shisha'

export interface BranchProfile {
  emirate: Emirate
  /** 'mainland', or the free zone. */
  zone: string
  venueTypes: readonly VenueType[]
  insideHotel: boolean
  alcoholLicensed: boolean
  shishaLicensed: boolean
  answers: Partial<Record<ActivityQuestion, boolean>>
}

export interface Applies {
  emirates?: readonly Emirate[]
  venues?: readonly VenueType[]
  notVenues?: readonly VenueType[]
  /** At least one of these must be true. */
  anyOf?: readonly Activity[]
  /** All of these must be true. */
  allOf?: readonly Activity[]
  insideHotel?: boolean
  freeZone?: boolean
}

export const CATEGORIES = [
  'business',
  'food',
  'safety',
  'alcohol',
  'shisha',
  'entertainment',
  'delivery',
  'environment',
  'staff',
  'contract',
  'consumer',
] as const
export type Category = (typeof CATEGORIES)[number]

/** branch: one per branch. staff, vehicle, event: one per person, vehicle or event, added when needed. */
export type Holder = 'branch' | 'staff' | 'vehicle' | 'event'
/** paper: has a document to keep. duty: something to do or display, confirmed by the owner. */
export type RequirementKind = 'paper' | 'duty'

export const DOCUMENTS = {
  trade_licence: t('Copy of the trade licence', 'نسخة من الرخصة التجارية'),
  tenancy: t('Tenancy contract', 'عقد الإيجار'),
  emirates_id: t('Emirates ID of the owner or manager', 'الهوية الإماراتية للمالك أو المدير'),
  passport: t('Passport copy', 'نسخة من جواز السفر'),
  photo: t('Passport photo', 'صورة شخصية'),
  floor_plan: t('Approved layout drawing', 'المخطط المعتمد'),
  fire_certificate: t('Civil defence certificate', 'شهادة الدفاع المدني'),
  contract: t('Signed contract with an approved company', 'عقد موقع مع شركة معتمدة'),
  service_report: t('Last service report', 'تقرير الصيانة الأخير'),
  fee_receipt: t('Fee payment receipt', 'إيصال دفع الرسوم'),
  certificate: t('Certificate', 'الشهادة'),
  medical: t('Medical test result', 'نتيجة الفحص الطبي'),
  insurance: t('Health insurance policy', 'وثيقة التأمين الصحي'),
  performer: t(
    'Performer names in Arabic and English, passport, nationality and profession',
    'أسماء الفنانين بالعربية والإنجليزية وجواز السفر والجنسية والمهنة',
  ),
  vehicle: t('Vehicle registration', 'ملكية المركبة'),
  supplier_invoice: t('Supplier invoice', 'فاتورة المورد'),
  menu: t('Menu as printed', 'قائمة الطعام المطبوعة'),
} satisfies Record<string, Text>
export type DocumentKey = keyof typeof DOCUMENTS

export interface Requirement extends Dated {
  key: string
  holder: Holder
  kind: RequirementKind
  category: Category
  name: Text
  authority: Text
  /** Who needs it, in plain words. */
  who: Text
  applies: Applies
  /** Months between renewals. null: no fixed expiry. */
  renewMonths: number | null
  /** How long before the expiry date to start the renewal. */
  leadDays: number
  documents: readonly DocumentKey[]
  /** The fine or what happens without it, where the research found one. */
  consequence?: Text
  note?: Text
  /** Without it the branch is not ready for an inspection. */
  essential?: boolean
  /** The renewal cycle was not confirmed, so the product says to check it. */
  cycleAssumed?: boolean
  /** The date entered is when it was fitted or done: it runs out renewMonths later. */
  countsFromIssue?: boolean
}

const R = 'Research 02'
const EM = {
  dm: t('Dubai Municipality', 'بلدية دبي'),
  det: t('Dubai Department of Economy and Tourism', 'دائرة الاقتصاد والسياحة بدبي'),
  adafsa: t('Abu Dhabi Agriculture and Food Safety Authority', 'هيئة أبوظبي للزراعة والسلامة الغذائية'),
  added: t('Abu Dhabi Department of Economic Development', 'دائرة التنمية الاقتصادية في أبوظبي'),
  dct: t('Abu Dhabi Department of Culture and Tourism', 'دائرة الثقافة والسياحة في أبوظبي'),
  sedd: t('Sharjah Economic Development Department', 'دائرة التنمية الاقتصادية في الشارقة'),
  ded: t('Department of Economic Development of the emirate', 'دائرة التنمية الاقتصادية في الإمارة'),
  municipality: t('Municipality of the emirate', 'بلدية الإمارة'),
  civil: t('Civil Defence of the emirate', 'الدفاع المدني في الإمارة'),
  dcd: t('Dubai Civil Defence', 'الدفاع المدني بدبي'),
  adcda: t('Abu Dhabi Civil Defence Authority', 'هيئة أبوظبي للدفاع المدني'),
  moi: t('Ministry of Interior', 'وزارة الداخلية'),
  mohre: t('Ministry of Human Resources and Emiratisation', 'وزارة الموارد البشرية والتوطين'),
  rta: t('Roads and Transport Authority', 'هيئة الطرق والمواصلات'),
  dmt: t('Abu Dhabi Department of Municipalities and Transport', 'دائرة البلديات والنقل في أبوظبي'),
  tourism: t('Tourism authority of the emirate', 'هيئة السياحة في الإمارة'),
  moccae: t('Ministry of Climate Change and Environment', 'وزارة التغير المناخي والبيئة'),
  tdra: t(
    'Telecommunications and Digital Government Regulatory Authority',
    'هيئة تنظيم الاتصالات والحكومة الرقمية',
  ),
  zone: t('Free zone authority', 'سلطة المنطقة الحرة'),
  federal: t('Federal law', 'القانون الاتحادي'),
} as const

const NORTH: readonly Emirate[] = ['AJM', 'UAQ', 'FUJ']
const NOT_DXB_AUH: readonly Emirate[] = ['SHJ', 'AJM', 'UAQ', 'RAK', 'FUJ']
const DINE_IN_ONLY: readonly VenueType[] = ['cloud_kitchen', 'catering', 'food_truck']
const ALL_STAFF = t('Every food handler', 'كل من يتعامل مع الطعام')
const EVERY = t('Every branch', 'كل فرع')

interface Make {
  key: string
  category: Category
  name: Text
  authority: Text
  source: string
  confidence: Confidence
  holder?: Holder
  kind?: RequirementKind
  who?: Text
  applies?: Applies
  renewMonths?: number | null
  leadDays?: number
  documents?: readonly DocumentKey[]
  consequence?: Text
  note?: Text
  essential?: boolean
  cycleAssumed?: boolean
  countsFromIssue?: boolean
  validFrom?: string
}
const rule = (m: Make): Requirement => ({
  holder: 'branch',
  kind: 'paper',
  who: EVERY,
  applies: {},
  renewMonths: 12,
  leadDays: 30,
  documents: [],
  validFrom: '2020-01-01',
  ...m,
})

const SHJ_BAN_ALCOHOL = t('Alcohol is not sold in Sharjah.', 'لا تباع المشروبات الكحولية في الشارقة.')

export const REQUIREMENTS: readonly Requirement[] = [
  // ----- The business -----
  rule({
    key: 'trade_licence_dxb',
    category: 'business',
    name: t('Trade licence', 'الرخصة التجارية'),
    authority: EM.det,
    applies: { emirates: ['DXB'], freeZone: false },
    documents: ['tenancy', 'emirates_id', 'passport', 'fee_receipt'],
    note: t(
      'Up to 4 years on request. Renew in the last month.',
      'حتى 4 سنوات عند الطلب. جدد خلال الشهر الأخير.',
    ),
    essential: true,
    source: `${R} §2.1; Dubai Law 13 of 2011`,
    confidence: 'official',
  }),
  rule({
    key: 'trade_licence_auh',
    category: 'business',
    name: t('Economic licence', 'الرخصة الاقتصادية'),
    authority: EM.added,
    applies: { emirates: ['AUH'], freeZone: false },
    documents: ['tenancy', 'emirates_id', 'passport', 'fee_receipt'],
    essential: true,
    source: `${R} §2.1; TAMM economic licence renewal`,
    confidence: 'official',
  }),
  rule({
    key: 'trade_licence_shj',
    category: 'business',
    name: t('Trade licence', 'الرخصة التجارية'),
    authority: EM.sedd,
    applies: { emirates: ['SHJ'], freeZone: false },
    documents: ['tenancy', 'emirates_id', 'passport', 'fee_receipt'],
    essential: true,
    source: `${R} §2.1`,
    confidence: 'unclear',
  }),
  rule({
    key: 'trade_licence_other',
    category: 'business',
    name: t('Trade licence', 'الرخصة التجارية'),
    authority: EM.ded,
    applies: { emirates: ['AJM', 'UAQ', 'RAK', 'FUJ'], freeZone: false },
    documents: ['tenancy', 'emirates_id', 'passport', 'fee_receipt'],
    essential: true,
    source: `${R} §2.1`,
    confidence: 'unclear',
  }),
  rule({
    key: 'zone_licence',
    category: 'business',
    name: t('Free zone licence', 'رخصة المنطقة الحرة'),
    authority: EM.zone,
    applies: { freeZone: true },
    documents: ['tenancy', 'passport', 'fee_receipt'],
    note: t(
      'DIFC, DDA, Trakhees, DHCC, ADGM and others have their own rules.',
      'لمركز دبي المالي وسلطة دبي للتطوير وتراخيص ومدينة دبي الطبية وسوق أبوظبي العالمي وغيرها قواعد خاصة.',
    ),
    essential: true,
    source: `${R} §2.1`,
    confidence: 'reported',
  }),
  rule({
    key: 'tenancy_contract',
    category: 'business',
    name: t('Tenancy contract (Ejari or Tawtheeq)', 'عقد الإيجار (إيجاري أو توثيق)'),
    authority: t('Land or municipality department of the emirate', 'دائرة الأراضي أو البلدية في الإمارة'),
    leadDays: 90,
    documents: ['trade_licence', 'emirates_id'],
    essential: true,
    source: `${R} §2.1`,
    confidence: 'reported',
  }),
  rule({
    key: 'signboard_permit',
    category: 'business',
    name: t('Signboard permit', 'تصريح اللوحة الإعلانية'),
    authority: t('Economy department or municipality', 'دائرة الاقتصاد أو البلدية'),
    documents: ['trade_licence', 'floor_plan', 'fee_receipt'],
    source: `${R} §2.1: no official source found`,
    confidence: 'unclear',
    cycleAssumed: true,
  }),
  rule({
    key: 'cctv_dxb',
    category: 'safety',
    name: t('CCTV approval and maintenance contract', 'اعتماد كاميرات المراقبة وعقد صيانتها'),
    authority: t('SIRA (Security Industry Regulatory Agency)', 'مؤسسة تنظيم الصناعة الأمنية (سيرا)'),
    applies: { emirates: ['DXB'] },
    documents: ['contract', 'floor_plan', 'service_report'],
    note: t(
      'Keep 31 days of recording at 10 pictures a second or more. Cover entrances, exits, reception, cash desk and seating, and where you sell alcohol, its service and store. No sound without approval.',
      'احتفظ بالتسجيلات 31 يوماً بمعدل 10 صور في الثانية على الأقل. غطِّ المداخل والمخارج والاستقبال والصندوق والجلسات، وإن كنت تبيع المشروبات الكحولية فمكان تقديمها ومخزنها. لا تسجيل للصوت دون موافقة.',
    ),
    essential: true,
    source: `${R} §2.1, §2.3; SIRA restaurant requirements and 2025 manual`,
    confidence: 'official',
    cycleAssumed: true,
  }),
  rule({
    key: 'cctv_auh',
    category: 'safety',
    name: t('CCTV approval and maintenance contract', 'اعتماد كاميرات المراقبة وعقد صيانتها'),
    authority: t('Monitoring and Control Centre, Abu Dhabi', 'مركز المتابعة والتحكم في أبوظبي'),
    applies: { emirates: ['AUH'] },
    documents: ['contract', 'floor_plan', 'service_report'],
    note: t(
      'Recording is kept 30 to 180 days by category. Restaurants are not named: ask.',
      'مدة حفظ التسجيلات من 30 إلى 180 يوماً حسب الفئة. المطاعم غير مذكورة: استفسر.',
    ),
    source: `${R} §2.3`,
    confidence: 'reported',
    cycleAssumed: true,
  }),
  rule({
    key: 'cctv_other',
    category: 'safety',
    name: t('CCTV approval', 'اعتماد كاميرات المراقبة'),
    authority: t('Police of the emirate', 'شرطة الإمارة'),
    applies: { emirates: NOT_DXB_AUH },
    documents: ['contract', 'floor_plan'],
    note: t(
      'Sharjah sources say 30 days or 6 months of recording. Do not delete without checking.',
      'تذكر المصادر في الشارقة 30 يوماً أو 6 أشهر. لا تحذف قبل التأكد.',
    ),
    source: `${R} §2.3: sources conflict`,
    confidence: 'unclear',
    cycleAssumed: true,
  }),

  // ----- Food -----
  rule({
    key: 'food_permit_dxb',
    category: 'food',
    name: t('Food establishment permit', 'تصريح المنشأة الغذائية'),
    authority: EM.dm,
    applies: { emirates: ['DXB'] },
    documents: ['trade_licence', 'floor_plan', 'fee_receipt'],
    essential: true,
    source: `${R} §2.1`,
    confidence: 'reported',
    cycleAssumed: true,
  }),
  rule({
    key: 'food_permit_auh',
    category: 'food',
    name: t('Food establishment approval (before opening)', 'موافقة المنشأة الغذائية (قبل الافتتاح)'),
    authority: EM.adafsa,
    applies: { emirates: ['AUH'] },
    documents: ['trade_licence', 'floor_plan', 'fee_receipt'],
    essential: true,
    source: `${R} §2.1; ADAFSA Code of Practice 29`,
    confidence: 'reported',
    cycleAssumed: true,
  }),
  rule({
    key: 'food_permit_other',
    category: 'food',
    name: t('Food establishment permit', 'تصريح المنشأة الغذائية'),
    authority: EM.municipality,
    applies: { emirates: NOT_DXB_AUH },
    documents: ['trade_licence', 'floor_plan', 'fee_receipt'],
    essential: true,
    source: `${R} §2.1`,
    confidence: 'reported',
    cycleAssumed: true,
  }),
  rule({
    key: 'foodwatch_records',
    category: 'food',
    kind: 'duty',
    name: t('FoodWatch registration and records', 'التسجيل في نظام فودواتش وحفظ السجلات فيه'),
    authority: EM.dm,
    applies: { emirates: ['DXB'] },
    renewMonths: null,
    note: t(
      'Food safety records and certificates are kept on FoodWatch. Export from here and enter them there. An A, B or C grade is needed for municipality permits.',
      'تحفظ سجلات وشهادات سلامة الأغذية في فودواتش. صدّرها من هنا وأدخلها هناك. يلزم تقييم A أو B أو C لتصاريح البلدية.',
    ),
    essential: true,
    source: `${R} §3 FS1; DM circular 2019`,
    confidence: 'official',
  }),
  rule({
    key: 'grade_display_auh',
    category: 'food',
    kind: 'duty',
    name: t('Zadna rating on display', 'عرض تقييم زادنا'),
    authority: EM.adafsa,
    applies: { emirates: ['AUH'] },
    renewMonths: null,
    source: `${R} §3 FS9`,
    confidence: 'official',
    validFrom: '2023-01-01',
  }),
  rule({
    key: 'haccp_auh',
    category: 'food',
    kind: 'duty',
    name: t('HACCP food safety plan and diary', 'خطة ويوميات سلامة الأغذية (الهاسب)'),
    authority: EM.adafsa,
    applies: { emirates: ['AUH'] },
    renewMonths: null,
    essential: true,
    source: `${R} §3 FS8; ADAFSA Code of Practice 29`,
    confidence: 'official',
  }),
  rule({
    key: 'sfsp_shj',
    category: 'food',
    kind: 'duty',
    name: t('Food safety programme (SFSP) documented and followed', 'برنامج سلامة الأغذية (SFSP) موثق ومطبق'),
    authority: EM.municipality,
    applies: { emirates: ['SHJ'] },
    renewMonths: null,
    essential: true,
    source: `${R} §2.2; Sharjah Food Control Manual`,
    confidence: 'official',
  }),
  rule({
    key: 'pork_permit_dxb',
    category: 'food',
    name: t('Permit to serve pork and non-halal food', 'تصريح تقديم لحم الخنزير والأغذية غير الحلال'),
    authority: EM.dm,
    who: t(
      'Only 5-star hotels and permitted places. Stand-alone restaurants cannot serve pork.',
      'الفنادق من فئة 5 نجوم والأماكن المصرح لها فقط. لا يجوز للمطاعم المستقلة تقديم لحم الخنزير.',
    ),
    applies: { emirates: ['DXB'], allOf: ['pork'] },
    documents: ['trade_licence', 'floor_plan', 'menu', 'fee_receipt'],
    consequence: t(
      'Up to AED 500,000 for pork or alcohol food without permission.',
      'غرامة تصل إلى 500,000 درهم لتقديم أغذية تحتوي على الخنزير أو الكحول دون تصريح.',
    ),
    essential: true,
    source: `${R} §2.1; Federal Law 10 of 2015`,
    confidence: 'official',
  }),
  rule({
    key: 'pork_permit_auh',
    category: 'food',
    name: t('Permit to serve pork and non-halal food', 'تصريح تقديم لحم الخنزير والأغذية غير الحلال'),
    authority: EM.adafsa,
    applies: { emirates: ['AUH'], allOf: ['pork'] },
    documents: ['trade_licence', 'floor_plan', 'menu'],
    consequence: t('Up to AED 500,000 without permission.', 'غرامة تصل إلى 500,000 درهم دون تصريح.'),
    essential: true,
    source: `${R} §2.1`,
    confidence: 'reported',
    cycleAssumed: true,
  }),
  rule({
    key: 'pork_permit_other',
    category: 'food',
    name: t('Permit to serve pork and non-halal food', 'تصريح تقديم لحم الخنزير والأغذية غير الحلال'),
    authority: EM.municipality,
    applies: { emirates: NOT_DXB_AUH, allOf: ['pork'] },
    documents: ['trade_licence', 'floor_plan', 'menu'],
    consequence: t('Up to AED 500,000 without permission.', 'غرامة تصل إلى 500,000 درهم دون تصريح.'),
    essential: true,
    source: `${R} §2.1`,
    confidence: 'unclear',
    cycleAssumed: true,
  }),
  rule({
    key: 'pork_separation',
    category: 'food',
    kind: 'duty',
    name: t(
      'Non-halal dishes apart on the menu, "Pork products only" sign and separate utensils',
      'فصل الأطباق غير الحلال في القائمة ولافتة "لمنتجات لحم الخنزير فقط" وأدوات منفصلة',
    ),
    authority: EM.dm,
    applies: { allOf: ['pork'] },
    renewMonths: null,
    essential: true,
    source: `${R} §3.1 M3; Dubai Food Code 2013`,
    confidence: 'official',
  }),
  rule({
    key: 'menu_allergens',
    category: 'consumer',
    kind: 'duty',
    name: t(
      'Printed menu in Arabic and English with allergens marked',
      'قائمة طعام مطبوعة بالعربية والإنجليزية مع توضيح مسببات الحساسية',
    ),
    authority: EM.municipality,
    renewMonths: null,
    essential: true,
    note: t('A QR menu alone is not enough.', 'لا تكفي قائمة الرمز QR وحدها.'),
    source: `${R} §3.1 M1, M2; Dubai Food Code 2013`,
    confidence: 'official',
  }),
  rule({
    key: 'menu_rak_labels',
    category: 'consumer',
    kind: 'duty',
    name: t(
      '"PORK", "ALCOHOL" or "NON HALAL" in bold on the menu',
      'كتابة "خنزير" أو "كحول" أو "غير حلال" بخط عريض في القائمة',
    ),
    authority: EM.municipality,
    applies: { emirates: ['RAK'] },
    renewMonths: null,
    source: `${R} §3.1 M4; RAK Food Code`,
    confidence: 'official',
    validFrom: '2024-01-01',
  }),
  rule({
    key: 'calories_auh',
    category: 'consumer',
    kind: 'duty',
    name: t('Calories shown for every item on every menu', 'عرض السعرات الحرارية لكل صنف في جميع القوائم'),
    authority: t('Abu Dhabi Department of Health', 'دائرة الصحة في أبوظبي'),
    applies: { emirates: ['AUH'], notVenues: ['catering'] },
    renewMonths: null,
    note: t('Places open less than 6 months are exempt.', 'تعفى المنشآت المفتوحة منذ أقل من 6 أشهر.'),
    source: `${R} §3.1 M5, M6`,
    confidence: 'official',
    validFrom: '2027-06-01',
  }),
  rule({
    key: 'healthy_menu_auh',
    category: 'consumer',
    kind: 'duty',
    name: t(
      'A healthy option in every menu category, approved recipes',
      'خيار صحي في كل فئة من القائمة بوصفات معتمدة',
    ),
    authority: EM.dct,
    who: t('Outlets licensed by DCT', 'المنشآت المرخصة من دائرة الثقافة والسياحة'),
    applies: { emirates: ['AUH'], allOf: ['tourism_licence'] },
    renewMonths: null,
    note: t(
      "Circular 7 of 2026. Half of children's items must be healthy.",
      'التعميم 7 لسنة 2026. يجب أن تكون نصف أصناف الأطفال صحية.',
    ),
    source: `${R} §3.1 M8`,
    confidence: 'reported',
    validFrom: '2026-10-01',
  }),
  rule({
    key: 'potassium_salt_auh',
    category: 'consumer',
    kind: 'duty',
    name: t(
      'Table salt with at least 25% potassium chloride, with proof of purchase',
      'ملح طعام يحتوي على 25% على الأقل من كلوريد البوتاسيوم مع إثبات الشراء',
    ),
    authority: EM.dct,
    who: t('Outlets licensed by DCT', 'المنشآت المرخصة من دائرة الثقافة والسياحة'),
    applies: { emirates: ['AUH'], allOf: ['tourism_licence'] },
    renewMonths: null,
    source: `${R} §3.1 M9; DCT Circular 8 of 2026`,
    confidence: 'reported',
    validFrom: '2026-10-01',
  }),
  rule({
    key: 'packaged_limits',
    category: 'food',
    kind: 'duty',
    name: t(
      'Sugar, salt and fat limits for packaged food you sell',
      'حدود السكر والملح والدهون للأغذية المعبأة التي تبيعها',
    ),
    authority: t('Ministry of Health and Prevention', 'وزارة الصحة ووقاية المجتمع'),
    applies: { allOf: ['packaged_retail'] },
    renewMonths: null,
    consequence: t('AED 5,000 to 500,000.', 'من 5,000 إلى 500,000 درهم.'),
    note: t(
      'Phased in from October 2026 to December 2030.',
      'يطبق على مراحل من أكتوبر 2026 حتى ديسمبر 2030.',
    ),
    source: `${R} §3 FS13`,
    confidence: 'reported',
    validFrom: '2026-10-01',
  }),
  rule({
    key: 'transparent_kitchen_dxb',
    category: 'food',
    kind: 'duty',
    name: t('Transparent Kitchen camera programme', 'برنامج كاميرات المطبخ الشفاف'),
    authority: EM.dm,
    applies: { emirates: ['DXB'] },
    renewMonths: null,
    note: t(
      'Reported as required for every restaurant in 2027. No official date.',
      'يقال إنه إلزامي لكل مطعم خلال 2027 دون تاريخ رسمي.',
    ),
    source: `${R} §3 FS12`,
    confidence: 'unclear',
    validFrom: '2027-01-01',
  }),

  // ----- Fire and gas -----
  rule({
    key: 'civil_defence',
    category: 'safety',
    name: t('Civil defence certificate', 'شهادة الدفاع المدني'),
    authority: EM.civil,
    leadDays: 45,
    documents: ['trade_licence', 'floor_plan', 'service_report', 'contract'],
    essential: true,
    source: `${R} §2.1`,
    confidence: 'reported',
    cycleAssumed: true,
  }),
  rule({
    key: 'hassantuk_dxb',
    category: 'safety',
    name: t('Hassantuk fire alarm subscription', 'اشتراك إنذار الحريق "حصنتك"'),
    authority: EM.dcd,
    applies: { emirates: ['DXB'] },
    documents: ['contract', 'fee_receipt'],
    essential: true,
    note: t('Equipment is replaced every 5 years.', 'تستبدل الأجهزة كل 5 سنوات.'),
    source: `${R} §2.1; Dubai Civil Defence`,
    confidence: 'official',
  }),
  rule({
    key: 'hassantuk_other',
    category: 'safety',
    name: t('Hassantuk fire alarm subscription', 'اشتراك إنذار الحريق "حصنتك"'),
    authority: EM.moi,
    applies: { emirates: ['AUH', 'SHJ', 'AJM', 'UAQ', 'RAK', 'FUJ'] },
    documents: ['contract', 'fee_receipt'],
    essential: true,
    source: `${R} §2.1`,
    confidence: 'official',
  }),
  rule({
    key: 'fire_alarm_replacement',
    category: 'safety',
    name: t('Replacing the Hassantuk alarm equipment', 'استبدال أجهزة إنذار "حصنتك"'),
    authority: EM.civil,
    renewMonths: 60,
    countsFromIssue: true,
    leadDays: 90,
    documents: ['service_report', 'fee_receipt'],
    note: t(
      'Enter the day the equipment was fitted. It is replaced 5 years later.',
      'أدخل يوم تركيب الأجهزة. تستبدل بعد 5 سنوات.',
    ),
    source: `${R} §2.1; Dubai Civil Defence`,
    confidence: 'official',
  }),
  rule({
    key: 'fire_maintenance',
    category: 'contract',
    name: t('Fire system and kitchen hood maintenance contract', 'عقد صيانة أنظمة الحريق وشفاط المطبخ'),
    authority: EM.civil,
    documents: ['contract', 'service_report'],
    source: `${R} §2.1`,
    confidence: 'unclear',
  }),
  rule({
    key: 'gas_certificate',
    category: 'safety',
    name: t('LPG gas system certificate', 'شهادة نظام الغاز'),
    authority: t('Civil Defence or gas supplier', 'الدفاع المدني أو مورد الغاز'),
    applies: { allOf: ['gas'] },
    documents: ['contract', 'service_report'],
    essential: true,
    source: `${R} §2.1`,
    confidence: 'unclear',
    cycleAssumed: true,
  }),

  // ----- Alcohol -----
  rule({
    key: 'alcohol_licence_dxb',
    category: 'alcohol',
    name: t('Alcohol licence', 'رخصة المشروبات الكحولية'),
    authority: EM.det,
    applies: { emirates: ['DXB'], allOf: ['alcohol'] },
    leadDays: 45,
    documents: ['trade_licence', 'floor_plan', 'fee_receipt', 'emirates_id'],
    consequence: t(
      'Serving without a permit: AED 500,000. Advertising alcohol: AED 20,000.',
      'التقديم دون تصريح: 500,000 درهم. الإعلان عن الكحول: 20,000 درهم.',
    ),
    note: t(
      'Fee AED 25,000 for a restaurant or club (2016 schedule).',
      'الرسوم 25,000 درهم للمطعم أو النادي (جدول 2016).',
    ),
    essential: true,
    source: `${R} §2.1, §9 A7; Dubai Decree 1 of 2016`,
    confidence: 'reported',
  }),
  rule({
    key: 'alcohol_licence_auh',
    category: 'alcohol',
    name: t('Alcohol licence', 'رخصة المشروبات الكحولية'),
    authority: EM.dct,
    applies: { emirates: ['AUH'], allOf: ['alcohol'] },
    leadDays: 28,
    documents: ['trade_licence', 'floor_plan', 'fee_receipt'],
    note: t(
      'Renew 4 weeks before expiry. AED 10,000 in a hotel, 25,000 independent (2021).',
      'جدد قبل 4 أسابيع من الانتهاء. 10,000 درهم في الفندق و25,000 للمنشأة المستقلة (2021).',
    ),
    essential: true,
    source: `${R} §2.1; DCT Circular 3 of 2021`,
    confidence: 'official',
  }),
  rule({
    key: 'alcohol_licence_rak',
    category: 'alcohol',
    name: t('Alcohol licence', 'رخصة المشروبات الكحولية'),
    authority: t('Ras Al Khaimah Tourism Development Authority', 'هيئة رأس الخيمة للتنمية السياحية'),
    applies: { emirates: ['RAK'], allOf: ['alcohol'] },
    documents: ['trade_licence', 'floor_plan', 'fee_receipt'],
    essential: true,
    source: `${R} §2.1`,
    confidence: 'reported',
    cycleAssumed: true,
  }),
  rule({
    key: 'alcohol_licence_north',
    category: 'alcohol',
    name: t('Alcohol licence', 'رخصة المشروبات الكحولية'),
    authority: EM.tourism,
    applies: { emirates: NORTH, allOf: ['alcohol'] },
    documents: ['trade_licence', 'floor_plan', 'fee_receipt'],
    essential: true,
    source: `${R} §2.1: not verified for this emirate`,
    confidence: 'unclear',
    cycleAssumed: true,
  }),
  rule({
    key: 'alcohol_records',
    category: 'alcohol',
    kind: 'duty',
    name: t(
      'Records of alcohol bought, sold and stored, open to inspectors',
      'سجلات المشروبات الكحولية المشتراة والمباعة والمخزنة ومتاحة للمفتشين',
    ),
    authority: EM.dct,
    applies: { emirates: ['AUH'], allOf: ['alcohol'] },
    renewMonths: null,
    note: t('Keep 5 years.', 'تحفظ 5 سنوات.'),
    essential: true,
    source: `${R} §9 A5; DCT Circular 3 of 2021`,
    confidence: 'official',
  }),
  rule({
    key: 'alcohol_age',
    category: 'alcohol',
    kind: 'duty',
    name: t(
      'Check the ID of anyone who may be under 21 before serving alcohol',
      'التحقق من هوية كل من قد يكون دون 21 عاماً قبل تقديم الكحول',
    ),
    authority: EM.federal,
    applies: { allOf: ['alcohol'] },
    renewMonths: null,
    consequence: t(
      'Up to 1 year in prison or AED 100,000. Checking an official ID is a defence.',
      'السجن حتى سنة أو غرامة 100,000 درهم. التحقق من هوية رسمية يعد دفاعاً.',
    ),
    essential: true,
    source: `${R} §9 A1, A2; Federal Decree-Law 31 of 2021 art. 363(4)`,
    confidence: 'reported',
  }),
  rule({
    key: 'nightlife_door_auh',
    category: 'alcohol',
    kind: 'duty',
    name: t(
      'No one under 21 and no national dress in bars and nightclubs',
      'منع من هم دون 21 عاماً ومرتدي الزي الوطني من دخول الحانات والنوادي الليلية',
    ),
    authority: EM.dct,
    applies: { emirates: ['AUH'], venues: ['bar', 'nightclub', 'lounge'], allOf: ['alcohol'] },
    renewMonths: null,
    essential: true,
    source: `${R} §4 T3; DCT manual 2024`,
    confidence: 'official',
  }),

  // ----- Shisha. Banned in Sharjah. -----
  rule({
    key: 'shisha_permit_dxb',
    category: 'shisha',
    name: t('Shisha and smoking area permit', 'تصريح الشيشة ومنطقة التدخين'),
    authority: EM.dm,
    applies: { emirates: ['DXB'], allOf: ['shisha'] },
    documents: ['trade_licence', 'floor_plan', 'fee_receipt'],
    essential: true,
    source: `${R} §2.1, §9 S3; DM GU118 and GU119`,
    confidence: 'official',
  }),
  rule({
    key: 'shisha_permit_auh',
    category: 'shisha',
    name: t('Shisha permit', 'تصريح الشيشة'),
    authority: EM.dmt,
    applies: { emirates: ['AUH'], allOf: ['shisha'] },
    documents: ['trade_licence', 'floor_plan', 'fee_receipt'],
    essential: true,
    source: `${R} §2.1: issuer not confirmed`,
    confidence: 'unclear',
    cycleAssumed: true,
  }),
  rule({
    key: 'shisha_permit_other',
    category: 'shisha',
    name: t('Shisha permit', 'تصريح الشيشة'),
    authority: EM.municipality,
    applies: { emirates: ['AJM', 'UAQ', 'RAK', 'FUJ'], allOf: ['shisha'] },
    documents: ['trade_licence', 'floor_plan', 'fee_receipt'],
    essential: true,
    source: `${R} §2.1`,
    confidence: 'unclear',
    cycleAssumed: true,
  }),
  rule({
    key: 'smoking_layout_dxb',
    category: 'shisha',
    kind: 'duty',
    name: t(
      'Approved smoking area layout and seat limit kept on site, no shisha in closed cabins',
      'مخطط منطقة التدخين المعتمد وحد المقاعد في الموقع ولا شيشة في المقصورات المغلقة',
    ),
    authority: EM.dm,
    applies: { emirates: ['DXB'], allOf: ['shisha'] },
    renewMonths: null,
    essential: true,
    source: `${R} §9 S3; DM GU118`,
    confidence: 'official',
  }),
  rule({
    key: 'shisha_age',
    category: 'shisha',
    kind: 'duty',
    name: t(
      'No shisha under 18, sign at the entrance, served inside the premises only',
      'لا شيشة لمن هم دون 18 عاماً مع لافتة عند المدخل وتقديمها داخل المنشأة فقط',
    ),
    authority: EM.federal,
    applies: { allOf: ['shisha'] },
    renewMonths: null,
    essential: true,
    source: `${R} §9 S1; Cabinet Decision 24 of 2013`,
    confidence: 'official',
    validFrom: '2014-01-01',
  }),
  rule({
    key: 'shisha_cafe_conditions',
    category: 'shisha',
    kind: 'duty',
    name: t(
      'Shisha café: 10:00 to 24:00, 150 m from homes, schools and mosques, at least 200 m²',
      'مقهى الشيشة: من 10:00 إلى 24:00 وعلى بعد 150 متراً من المساكن والمدارس والمساجد وبمساحة 200 متر مربع على الأقل',
    ),
    authority: EM.federal,
    applies: { venues: ['shisha', 'cafe'], allOf: ['shisha'] },
    renewMonths: null,
    note: t('Unless a special licence says otherwise.', 'ما لم تنص رخصة خاصة على خلاف ذلك.'),
    source: `${R} §9 S2; Cabinet Decision 24 of 2013`,
    confidence: 'reported',
    validFrom: '2014-01-01',
  }),

  // ----- Outdoor seating, music and events -----
  rule({
    key: 'outdoor_dxb',
    category: 'business',
    name: t('Outdoor seating permit', 'تصريح الجلسات الخارجية'),
    authority: EM.rta,
    applies: { emirates: ['DXB'], allOf: ['outdoor_seating'], notVenues: DINE_IN_ONLY },
    documents: ['trade_licence', 'floor_plan', 'fee_receipt'],
    note: t(
      '6 to 12 months. RTA for public pavements, with the municipality guideline.',
      'من 6 إلى 12 شهراً. هيئة الطرق للأرصفة العامة وفق دليل البلدية.',
    ),
    essential: true,
    source: `${R} §2.1; RTA service 330`,
    confidence: 'official',
  }),
  rule({
    key: 'outdoor_auh',
    category: 'business',
    name: t('Outdoor seating permit', 'تصريح الجلسات الخارجية'),
    authority: EM.dmt,
    applies: { emirates: ['AUH'], allOf: ['outdoor_seating'], notVenues: DINE_IN_ONLY },
    documents: ['trade_licence', 'floor_plan', 'fee_receipt'],
    consequence: t(
      'Fines of AED 5,000 and 3,000. AED 10,000 deposit.',
      'غرامات 5,000 و3,000 درهم. تأمين 10,000 درهم.',
    ),
    essential: true,
    source: `${R} §2.1; TAMM temporary outdoor seating`,
    confidence: 'official',
  }),
  rule({
    key: 'outdoor_other',
    category: 'business',
    name: t('Outdoor seating permit', 'تصريح الجلسات الخارجية'),
    authority: EM.municipality,
    applies: { emirates: NOT_DXB_AUH, allOf: ['outdoor_seating'], notVenues: DINE_IN_ONLY },
    documents: ['trade_licence', 'floor_plan', 'fee_receipt'],
    essential: true,
    source: `${R} §2.1: not verified for this emirate`,
    confidence: 'unclear',
    cycleAssumed: true,
  }),
  rule({
    key: 'entertainment_dxb',
    category: 'entertainment',
    name: t(
      'Entertainment activity permit (DJ, band, shows)',
      'تصريح النشاط الترفيهي (دي جي أو فرقة أو عروض)',
    ),
    authority: EM.det,
    applies: { emirates: ['DXB'], allOf: ['entertainment'] },
    renewMonths: 3,
    leadDays: 21,
    documents: ['trade_licence', 'performer', 'fee_receipt'],
    note: t(
      'Valid up to 3 months. Changes cost AED 500 (restaurants) or 800 (hotels).',
      'صالح حتى 3 أشهر. رسوم التعديل 500 درهم (مطاعم) أو 800 (فنادق).',
    ),
    essential: true,
    source: `${R} §2.1, §4; DET activity permit`,
    confidence: 'official',
  }),
  rule({
    key: 'entertainment_auh',
    category: 'entertainment',
    name: t('Entertainment and performer permit', 'تصريح الترفيه والفنانين'),
    authority: EM.dct,
    applies: { emirates: ['AUH'], allOf: ['entertainment'] },
    renewMonths: 3,
    leadDays: 21,
    documents: ['trade_licence', 'performer', 'fee_receipt'],
    note: t(
      'A 2024 manual barred music events in commercial restaurants; Circular 9 of 2025 changed this. Check before booking.',
      'منع دليل 2024 الفعاليات الموسيقية في المطاعم التجارية ثم عدل التعميم 9 لسنة 2025 ذلك. تأكد قبل الحجز.',
    ),
    essential: true,
    source: `${R} §2.1, §4 T4`,
    confidence: 'unclear',
  }),
  rule({
    key: 'entertainment_other',
    category: 'entertainment',
    name: t('Entertainment permit (DJ, band, shows)', 'تصريح الترفيه (دي جي أو فرقة أو عروض)'),
    authority: EM.tourism,
    applies: { emirates: NOT_DXB_AUH, allOf: ['entertainment'] },
    renewMonths: 3,
    leadDays: 21,
    documents: ['trade_licence', 'performer', 'fee_receipt'],
    essential: true,
    source: `${R} §2.1: not verified for this emirate`,
    confidence: 'unclear',
    cycleAssumed: true,
  }),
  rule({
    key: 'det_epermits',
    category: 'entertainment',
    name: t('DET ePermits account', 'حساب التصاريح الإلكترونية لدى دائرة الاقتصاد والسياحة'),
    authority: EM.det,
    applies: { emirates: ['DXB'], anyOf: ['entertainment', 'events'] },
    documents: ['trade_licence', 'fee_receipt'],
    note: t('AED 300 plus 20 a year.', '300 درهم و20 درهماً سنوياً.'),
    source: `${R} §2.1`,
    confidence: 'official',
  }),
  rule({
    key: 'music_licence',
    category: 'entertainment',
    name: t('Music licence (recorded or live music)', 'رخصة الموسيقى (المسجلة أو الحية)'),
    authority: t(
      'Music Nation and Emirates Music Rights Association',
      'ميوزك نيشن وجمعية الإمارات لحقوق الموسيقى',
    ),
    applies: { anyOf: ['background_music', 'entertainment'] },
    documents: ['trade_licence', 'fee_receipt'],
    note: t(
      'Fee collection is postponed, no new date. Expected: AED 1,500 to 4,800 by seats, at most 8,000 with a DJ.',
      'تحصيل الرسوم مؤجل دون موعد جديد. المتوقع: من 1,500 إلى 4,800 درهم حسب المقاعد وبحد أقصى 8,000 مع دي جي.',
    ),
    source: `${R} §2.1, §9; MR 136 of 2026`,
    confidence: 'reported',
  }),
  rule({
    key: 'event_permit_dxb',
    category: 'entertainment',
    holder: 'event',
    name: t('One-off event permit', 'تصريح فعالية لمرة واحدة'),
    authority: EM.det,
    who: t('Each special event', 'كل فعالية خاصة'),
    applies: { emirates: ['DXB'], allOf: ['events'] },
    renewMonths: null,
    leadDays: 28,
    documents: ['trade_licence', 'performer', 'fee_receipt'],
    note: t(
      'The trade licence must be valid at least 4 weeks before the event.',
      'يجب أن تكون الرخصة التجارية سارية قبل الفعالية بأربعة أسابيع على الأقل.',
    ),
    source: `${R} §2.1`,
    confidence: 'official',
  }),
  rule({
    key: 'event_permit_auh',
    category: 'entertainment',
    holder: 'event',
    name: t('Event permit', 'تصريح الفعالية'),
    authority: EM.dct,
    who: t('Each special event', 'كل فعالية خاصة'),
    applies: { emirates: ['AUH'], allOf: ['events'] },
    renewMonths: null,
    leadDays: 28,
    documents: ['trade_licence', 'performer', 'fee_receipt'],
    source: `${R} §2.1`,
    confidence: 'official',
  }),
  rule({
    key: 'event_permit_other',
    category: 'entertainment',
    holder: 'event',
    name: t('Event permit', 'تصريح الفعالية'),
    authority: EM.tourism,
    who: t('Each special event', 'كل فعالية خاصة'),
    applies: { emirates: NOT_DXB_AUH, allOf: ['events'] },
    renewMonths: null,
    leadDays: 28,
    documents: ['trade_licence', 'performer', 'fee_receipt'],
    source: `${R} §2.1: not verified for this emirate`,
    confidence: 'unclear',
  }),
  rule({
    key: 'ticketing_permit',
    category: 'entertainment',
    holder: 'event',
    name: t('Ticketing permit and approved ticket seller', 'تصريح بيع التذاكر وبائع تذاكر معتمد'),
    authority: EM.det,
    who: t('Each event with tickets', 'كل فعالية بتذاكر'),
    applies: { emirates: ['DXB'], allOf: ['events'] },
    renewMonths: null,
    leadDays: 28,
    consequence: t('Late fee within 24 hours of the event.', 'رسوم تأخير خلال 24 ساعة من الفعالية.'),
    source: `${R} §4 T5; DET`,
    confidence: 'official',
  }),
  rule({
    key: 'ramadan_daytime_shj',
    category: 'food',
    name: t('Ramadan daytime permit', 'تصريح العمل في نهار رمضان'),
    authority: EM.municipality,
    applies: { emirates: ['SHJ'], allOf: ['ramadan_daytime'] },
    leadDays: 45,
    documents: ['trade_licence', 'fee_receipt'],
    note: t(
      'AED 3,000 for cooking and takeaway by day, no dine-in. AED 500 to display food 3 hours before iftar.',
      '3,000 درهم للطهي والطلبات الخارجية نهاراً دون تناول في المكان. 500 درهم لعرض الطعام قبل الإفطار بثلاث ساعات.',
    ),
    source: `${R} §2.1; Sharjah 24, 2026`,
    confidence: 'official',
  }),

  rule({
    key: 'extended_hours_shj',
    category: 'business',
    name: t(
      'Extended or 24-hour opening permit (also Ramadan and Eid)',
      'تصريح تمديد ساعات العمل أو العمل 24 ساعة (ويشمل رمضان والعيد)',
    ),
    authority: EM.municipality,
    applies: { emirates: ['SHJ'], allOf: ['extended_hours'] },
    documents: ['trade_licence', 'fee_receipt'],
    note: t(
      'Issued per season or per year. Check which one with the municipality.',
      'يصدر للموسم أو للسنة. تأكد من البلدية.',
    ),
    source: `${R} §2.1: Sharjah issues Ramadan and Eid extensions`,
    confidence: 'unclear',
    cycleAssumed: true,
  }),

  rule({
    key: 'ramadan_display_shj',
    category: 'food',
    name: t('Ramadan food display permit', 'تصريح عرض الطعام في رمضان'),
    authority: EM.municipality,
    applies: { emirates: ['SHJ'], allOf: ['ramadan_display'] },
    leadDays: 45,
    documents: ['trade_licence', 'fee_receipt'],
    note: t(
      'AED 500. From 3 hours before iftar, in closed glass cases at least 100 cm high.',
      '500 درهم. قبل الإفطار بثلاث ساعات وفي خزائن زجاجية مغلقة بارتفاع 100 سم على الأقل.',
    ),
    essential: true,
    source: `${R} §9: Sharjah 24, 2026`,
    confidence: 'official',
  }),

  // ----- Contracts and routine services -----
  rule({
    key: 'pest_contract',
    category: 'contract',
    name: t('Pest control contract with an approved company', 'عقد مكافحة الآفات مع شركة معتمدة'),
    authority: EM.municipality,
    documents: ['contract', 'service_report'],
    essential: true,
    source: `${R} §2.1, §3 FS5`,
    confidence: 'reported',
  }),
  rule({
    key: 'waste_contract',
    category: 'contract',
    name: t('Waste collection contract', 'عقد جمع النفايات'),
    authority: EM.municipality,
    documents: ['contract'],
    source: `${R} §2.1`,
    confidence: 'reported',
  }),
  rule({
    key: 'oil_contract',
    category: 'contract',
    name: t('Used cooking oil collection contract', 'عقد جمع زيوت الطهي المستعملة'),
    authority: EM.municipality,
    applies: { notVenues: ['bar', 'nightclub'] },
    documents: ['contract', 'service_report'],
    note: t(
      'Keep the date, litres and manifest of every collection.',
      'احتفظ بتاريخ وكمية ومستند كل عملية جمع.',
    ),
    source: `${R} §6`,
    confidence: 'reported',
  }),
  rule({
    key: 'grease_contract',
    category: 'contract',
    name: t('Grease trap and cleaning contract', 'عقد تنظيف مصيدة الشحوم'),
    authority: EM.municipality,
    documents: ['contract', 'service_report'],
    essential: true,
    source: `${R} §3 FS7; Dubai Local Order 8 of 2002`,
    confidence: 'reported',
  }),
  rule({
    key: 'water_tank_certificate',
    category: 'contract',
    name: t('Water tank cleaning certificate', 'شهادة تنظيف خزانات المياه'),
    authority: EM.municipality,
    renewMonths: 6,
    documents: ['certificate', 'contract'],
    note: t('At least twice a year by an approved company.', 'مرتين على الأقل في السنة من شركة معتمدة.'),
    essential: true,
    source: `${R} §3 FS6; DM GU17`,
    confidence: 'official',
  }),

  // ----- Environment -----
  rule({
    key: 'single_use_plastic',
    category: 'environment',
    kind: 'duty',
    name: t(
      'No banned single-use plastic: bags, cups, lids, cutlery, plates, straws, foam boxes',
      'عدم استخدام البلاستيك الممنوع: الأكياس والأكواب والأغطية وأدوات المائدة والأطباق والماصات وعلب الفوم',
    ),
    authority: EM.moccae,
    renewMonths: null,
    consequence: t(
      'Dubai: AED 200, doubled on repeat, up to 2,000.',
      'دبي: 200 درهم وتتضاعف عند التكرار حتى 2,000.',
    ),
    source: `${R} §6; Ministerial Decision 380 of 2022`,
    confidence: 'official',
    validFrom: '2026-01-01',
  }),
  rule({
    key: 'food_waste_sorting',
    category: 'environment',
    kind: 'duty',
    name: t('Sort food and other waste', 'فرز نفايات الطعام وغيرها'),
    authority: EM.moccae,
    who: t(
      'Hotels and large restaurants (no size limit published)',
      'الفنادق والمطاعم الكبيرة (دون حد معلن للحجم)',
    ),
    applies: { venues: ['restaurant', 'hotel_outlet', 'catering', 'canteen'] },
    renewMonths: null,
    source: `${R} §6; u.ae`,
    confidence: 'official',
  }),

  // ----- Delivery, vehicles, transport -----
  rule({
    key: 'rider_permit',
    category: 'delivery',
    holder: 'staff',
    name: t('Delivery rider permit', 'تصريح سائق التوصيل'),
    authority: EM.mohre,
    who: t('Every delivery rider', 'كل سائق توصيل'),
    applies: { allOf: ['delivery_riders'] },
    renewMonths: 24,
    documents: ['passport', 'photo', 'medical'],
    consequence: t('A rider without a permit must not be sent out.', 'لا يجوز إرسال سائق دون تصريح.'),
    essential: true,
    source: `${R} §2.2, §7 L6; Cabinet Resolution 174 of 2026`,
    confidence: 'official',
    cycleAssumed: true,
    validFrom: '2027-01-01',
  }),
  rule({
    key: 'rider_rules',
    category: 'delivery',
    kind: 'duty',
    name: t(
      'Riders: uniform, no backpack, no passenger, approved vehicle system',
      'السائقون: زي موحد ودون حقيبة ظهر أو راكب مع نظام المركبة المعتمد',
    ),
    authority: EM.mohre,
    applies: { allOf: ['delivery_riders'] },
    renewMonths: null,
    source: `${R} §7 L6; Cabinet Resolution 174 of 2026 art. 10`,
    confidence: 'official',
    validFrom: '2027-01-01',
  }),
  rule({
    key: 'rider_midday',
    category: 'delivery',
    kind: 'duty',
    name: t(
      '15 June to 15 September: riders are not forced to work 12:30 to 15:00',
      'من 15 يونيو إلى 15 سبتمبر: لا يجبر السائقون على العمل من 12:30 إلى 15:00',
    ),
    authority: EM.mohre,
    applies: { allOf: ['delivery_riders'] },
    renewMonths: null,
    source: `${R} §7 L5`,
    confidence: 'reported',
  }),
  rule({
    key: 'delivery_transport',
    category: 'delivery',
    kind: 'duty',
    name: t(
      'Food in transit: hot at 60°C or more, cold at 5°C or less, 30 minutes at most without temperature control',
      'أثناء النقل: الساخن 60° أو أكثر والبارد 5° أو أقل وبحد أقصى 30 دقيقة دون تحكم بالحرارة',
    ),
    authority: EM.dm,
    applies: { anyOf: ['delivery_riders', 'central_kitchen', 'food_vehicle'] },
    renewMonths: null,
    source: `${R} §1.1; DM GU63`,
    confidence: 'official',
  }),
  rule({
    key: 'vehicle_permit_dxb',
    category: 'delivery',
    holder: 'vehicle',
    name: t('Food transport vehicle permit', 'تصريح مركبة نقل الأغذية'),
    authority: EM.dm,
    who: t('Every vehicle that carries food', 'كل مركبة تنقل الطعام'),
    applies: { emirates: ['DXB'], allOf: ['food_vehicle'] },
    documents: ['vehicle', 'trade_licence', 'fee_receipt'],
    essential: true,
    source: `${R} §2.2`,
    confidence: 'official',
  }),
  rule({
    key: 'vehicle_permit_other',
    category: 'delivery',
    holder: 'vehicle',
    name: t('Food transport vehicle permit', 'تصريح مركبة نقل الأغذية'),
    authority: EM.municipality,
    who: t('Every vehicle that carries food', 'كل مركبة تنقل الطعام'),
    applies: { emirates: ['AUH', 'SHJ', 'AJM', 'UAQ', 'RAK', 'FUJ'], allOf: ['food_vehicle'] },
    documents: ['vehicle', 'trade_licence'],
    source: `${R} §2.2: only Dubai was found`,
    confidence: 'unclear',
    cycleAssumed: true,
  }),

  // ----- Consumer, marketing, tourism -----
  rule({
    key: 'online_disclosure',
    category: 'consumer',
    kind: 'duty',
    name: t(
      'Online ordering page shows licence, address, prices, terms and return rules',
      'صفحة الطلب الإلكتروني تعرض الرخصة والعنوان والأسعار والشروط وسياسة الاسترجاع',
    ),
    authority: t('Ministry of Economy', 'وزارة الاقتصاد'),
    applies: { anyOf: ['delivery_riders', 'online_orders'] },
    renewMonths: null,
    source: `${R} §5 C9; Decree-Law 14 of 2023`,
    confidence: 'official',
    validFrom: '2023-01-01',
  }),
  rule({
    key: 'marketing_approval',
    category: 'consumer',
    name: t('Approval for telephone and message marketing', 'موافقة التسويق الهاتفي وبالرسائل'),
    authority: EM.tdra,
    applies: { allOf: ['marketing'] },
    renewMonths: null,
    documents: ['trade_licence'],
    consequence: t(
      'AED 75,000 for a first offence without approval.',
      '75,000 درهم للمخالفة الأولى دون موافقة.',
    ),
    note: t(
      'Calls 09:00 to 18:00. SMS only with consent, 07:00 to 21:00.',
      'المكالمات من 09:00 إلى 18:00. الرسائل بعد الموافقة فقط من 07:00 إلى 21:00.',
    ),
    source: `${R} §8 P8, P9; Cabinet Resolutions 56 and 57 of 2024`,
    confidence: 'official',
  }),
  rule({
    key: 'dct_tourism_licence',
    category: 'business',
    name: t('DCT tourism restaurant licence', 'رخصة المطعم السياحي'),
    authority: EM.dct,
    // The department's alcohol rules are for its tourism establishments, so an alcohol licence asks for it too.
    applies: { emirates: ['AUH'], anyOf: ['tourism_licence', 'alcohol'] },
    documents: ['trade_licence', 'floor_plan', 'fee_receipt'],
    essential: true,
    source: `${R} §4 T2`,
    confidence: 'official',
    cycleAssumed: true,
  }),
  rule({
    key: 'hotel_classification',
    category: 'business',
    kind: 'duty',
    name: t('Listed as a facility in the hotel classification', 'مدرج كمرفق ضمن تصنيف الفندق'),
    authority: EM.det,
    who: t('Outlets inside a hotel', 'المنافذ داخل الفنادق'),
    applies: { emirates: ['DXB'], insideHotel: true },
    renewMonths: null,
    source: `${R} §4 T1; Dubai Decree 17 of 2013`,
    confidence: 'reported',
  }),

  // ----- People -----
  rule({
    key: 'health_card',
    category: 'staff',
    holder: 'staff',
    name: t('Occupational health card', 'البطاقة الصحية المهنية'),
    authority: t('Municipality; ADPHC in Abu Dhabi', 'البلدية؛ ومركز أبوظبي للصحة العامة في أبوظبي'),
    who: ALL_STAFF,
    documents: ['passport', 'photo', 'medical'],
    consequence: t(
      'Dubai: renew within 30 days of expiry or AED 300 penalty.',
      'دبي: جدد خلال 30 يوماً من الانتهاء وإلا غرامة 300 درهم.',
    ),
    essential: true,
    source: `${R} §2.2`,
    confidence: 'official',
  }),
  rule({
    key: 'pic_dxb',
    category: 'staff',
    name: t('Person in charge of food safety (certified)', 'الشخص المسؤول عن سلامة الغذاء (معتمد)'),
    authority: EM.dm,
    who: t(
      'At least one full time; one on every shift for high-risk food',
      'شخص واحد على الأقل بدوام كامل؛ وفي كل مناوبة للأغذية عالية الخطورة',
    ),
    applies: { emirates: ['DXB'] },
    renewMonths: 60,
    leadDays: 60,
    documents: ['certificate', 'emirates_id'],
    note: t(
      'If this person leaves, name a replacement within 30 days, certified within 45.',
      'عند مغادرته عين بديلاً خلال 30 يوماً ويحصل على الشهادة خلال 45.',
    ),
    essential: true,
    source: `${R} §2.2; Dubai Food Code 2013, GU64`,
    confidence: 'official',
  }),
  rule({
    key: 'basic_training_dxb',
    category: 'staff',
    holder: 'staff',
    name: t('Basic food safety training', 'التدريب الأساسي على سلامة الغذاء'),
    authority: EM.dm,
    who: ALL_STAFF,
    applies: { emirates: ['DXB'] },
    renewMonths: 36,
    documents: ['certificate'],
    note: t(
      'Sources say a refresher every 1 or every 3 years.',
      'تذكر المصادر تجديداً كل سنة أو كل ثلاث سنوات.',
    ),
    essential: true,
    source: `${R} §2.2: sources conflict`,
    confidence: 'unclear',
    cycleAssumed: true,
  }),
  rule({
    key: 'efst_auh',
    category: 'staff',
    holder: 'staff',
    name: t('Essential Food Safety Training (EFST)', 'التدريب الأساسي على سلامة الغذاء (EFST)'),
    authority: EM.adafsa,
    who: ALL_STAFF,
    applies: { emirates: ['AUH'] },
    renewMonths: 36,
    documents: ['certificate'],
    essential: true,
    source: `${R} §2.2: validity differs between sources`,
    confidence: 'unclear',
    cycleAssumed: true,
  }),
  rule({
    key: 'ghp_shj',
    category: 'staff',
    holder: 'staff',
    name: t('Good hygiene practice training', 'تدريب الممارسات الصحية الجيدة'),
    authority: EM.municipality,
    who: t('Every food handler and at least 2 managers', 'كل من يتعامل مع الطعام ومديران على الأقل'),
    applies: { emirates: ['SHJ'] },
    renewMonths: 36,
    documents: ['certificate'],
    essential: true,
    source: `${R} §2.2; Sharjah Food Control Manual`,
    confidence: 'official',
    cycleAssumed: true,
  }),
  rule({
    key: 'ghp_managers_shj',
    category: 'staff',
    name: t('Two managers trained in good hygiene practice', 'مديران مدربان على الممارسات الصحية الجيدة'),
    authority: EM.municipality,
    who: t('At least 2 managers, besides every handler', 'مديران على الأقل إضافة إلى كل من يتعامل مع الطعام'),
    applies: { emirates: ['SHJ'] },
    renewMonths: 36,
    documents: ['certificate'],
    essential: true,
    note: t(
      'Taken from the training of managers in the staff files.',
      'تؤخذ من تدريب المديرين المسجل في ملفات الموظفين.',
    ),
    source: `${R} §2.2; Sharjah Food Control Manual`,
    confidence: 'official',
    cycleAssumed: true,
  }),
  rule({
    key: 'fsi_rak',
    category: 'staff',
    name: t(
      'Food Safety In-charge, present during working hours, certificate at the entrance',
      'مسؤول سلامة الغذاء متواجد خلال ساعات العمل وشهادته معلقة عند المدخل',
    ),
    authority: EM.municipality,
    applies: { emirates: ['RAK'] },
    documents: ['certificate', 'emirates_id'],
    essential: true,
    source: `${R} §2.2; RAK Municipality, October 2025`,
    confidence: 'official',
    cycleAssumed: true,
    validFrom: '2025-10-01',
  }),
  rule({
    key: 'supervisor_ajm',
    category: 'staff',
    name: t('Approved health supervisor', 'المشرف الصحي المعتمد'),
    authority: EM.municipality,
    applies: { emirates: ['AJM'] },
    documents: ['certificate', 'medical'],
    essential: true,
    source: `${R} §2.2; Ajman Municipality`,
    confidence: 'reported',
    cycleAssumed: true,
  }),
  rule({
    key: 'work_permit',
    category: 'staff',
    holder: 'staff',
    name: t('Work permit', 'تصريح العمل'),
    authority: EM.mohre,
    who: t('Every employee', 'كل موظف'),
    renewMonths: 24,
    leadDays: 60,
    documents: ['passport', 'photo', 'medical', 'insurance'],
    essential: true,
    source: `${R} §2.2; Ministerial Resolution 504 of 2026`,
    confidence: 'official',
  }),
  rule({
    key: 'health_insurance',
    category: 'staff',
    holder: 'staff',
    name: t('Health insurance, paid by the employer', 'التأمين الصحي على حساب صاحب العمل'),
    authority: EM.mohre,
    who: t('Every employee', 'كل موظف'),
    documents: ['insurance'],
    consequence: t('No work permit is issued or renewed without it.', 'لا يصدر تصريح العمل أو يجدد دونه.'),
    essential: true,
    source: `${R} §7 L8; Ministerial Resolution 504 of 2026`,
    confidence: 'official',
    validFrom: '2025-01-01',
  }),
  rule({
    key: 'alcohol_staff_age',
    category: 'staff',
    kind: 'duty',
    name: t(
      'Only staff aged 21 or more sell, serve or handle alcohol',
      'لا يبيع الكحول أو يقدمه أو يتعامل معه إلا من بلغ 21 عاماً',
    ),
    authority: EM.dct,
    applies: { emirates: ['AUH'], allOf: ['alcohol'] },
    renewMonths: null,
    essential: true,
    source: `${R} §7 L10; DCT Circular 3 of 2021`,
    confidence: 'official',
  }),
]

/** Why a branch cannot have something at all. Shown next to its list. */
export function bansFor(emirate: Emirate): Text[] {
  if (emirate !== 'SHJ') return []
  return [SHJ_BAN_ALCOHOL, t('Shisha is not served in Sharjah.', 'لا تقدم الشيشة في الشارقة.')]
}

function activity(profile: BranchProfile, a: Activity): boolean {
  if (a === 'alcohol') return profile.alcoholLicensed && profile.emirate !== 'SHJ'
  if (a === 'shisha') return profile.shishaLicensed && profile.emirate !== 'SHJ'
  return profile.answers[a] === true
}

export function appliesTo(requirement: Pick<Requirement, 'applies'>, profile: BranchProfile): boolean {
  const a = requirement.applies
  if (a.emirates && !a.emirates.includes(profile.emirate)) return false
  if (a.venues && !profile.venueTypes.some((v) => a.venues?.includes(v))) return false
  // Not needed only when every kind of business the branch is, is excluded.
  if (a.notVenues && profile.venueTypes.every((v) => a.notVenues?.includes(v))) return false
  if (a.insideHotel !== undefined && a.insideHotel !== profile.insideHotel) return false
  if (a.freeZone !== undefined && a.freeZone !== (profile.zone !== 'mainland')) return false
  if (a.allOf && !a.allOf.every((x) => activity(profile, x))) return false
  if (a.anyOf && !a.anyOf.some((x) => activity(profile, x))) return false
  return true
}

/** Everything this branch needs. With a day, only what is in force then. */
export function requirementsFor(profile: BranchProfile, day?: string): Requirement[] {
  return REQUIREMENTS.filter(
    (r) => appliesTo(r, profile) && (!day || (r.validFrom <= day && (!r.validTo || r.validTo >= day))),
  )
}

export const requirement = (key: string): Requirement | undefined => REQUIREMENTS.find((r) => r.key === key)

/** The research is unsure, so the product asks the owner to check with the authority. */
export const needsCheck = (r: Requirement): boolean => r.confidence === 'unclear' || r.cycleAssumed === true

/** The questions worth asking this branch: only those that can change its list. */
export function questionsFor(profile: BranchProfile): ActivityQuestion[] {
  return ACTIVITY_QUESTIONS.filter((q) => {
    const yes = requirementsFor({ ...profile, answers: { ...profile.answers, [q]: true } })
    const no = requirementsFor({ ...profile, answers: { ...profile.answers, [q]: false } })
    return yes.length !== no.length
  })
}

/** What we assume until the owner answers. */
export function defaultAnswers(venueTypes: readonly VenueType[]): Partial<Record<ActivityQuestion, boolean>> {
  const has = (...v: VenueType[]) => venueTypes.some((t) => v.includes(t))
  return {
    gas: !venueTypes.every((v) => v === 'bar' || v === 'nightclub'),
    entertainment: has('nightclub'),
    background_music: !venueTypes.every((v) => v === 'cloud_kitchen' || v === 'catering'),
    delivery_riders: has('cloud_kitchen'),
    food_vehicle: has('catering', 'food_truck'),
  }
}

/** Renewal steps to tick off. */
export const RENEWAL_STEPS: Record<'documents' | 'apply' | 'pay' | 'upload', Text> = {
  documents: t('Collect the documents', 'جمع المستندات'),
  apply: t('Send the application', 'تقديم الطلب'),
  pay: t('Pay the fee', 'دفع الرسوم'),
  upload: t('Upload the new certificate', 'رفع الشهادة الجديدة'),
}
export type RenewalStep = keyof typeof RENEWAL_STEPS

/** Reminders go out this many days before the expiry date, louder each time. */
export const REMINDER_DAYS = [90, 60, 30, 14, 7, 0] as const

/** From this day a delivery rider without a permit must not be sent out. */
export const RIDER_PERMIT_FROM = REQUIREMENTS.find((r) => r.key === 'rider_permit')?.validFrom ?? '2027-01-01'
