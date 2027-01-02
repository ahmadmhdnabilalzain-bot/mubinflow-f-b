import { z } from 'zod'
import { CalorieMethod } from '../catalog/manage.ts'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDate, IsoDateTime, Name, Ok, OptionalText, PositiveFils } from '../shared/fields.ts'
import { REPORT_GROUPS } from './report-shelf.ts'

/** Public contract of the compliance module: endpoints, schemas and types. */

const Text = z.object({ en: z.string(), ar: z.string() })
const Files = z.array(Id).max(20).default([])
const Tenth = z.int().min(-1000).max(4000)

export const ItemState = z.enum(['valid', 'due_soon', 'expired', 'missing'])
export type ItemState = z.infer<typeof ItemState>
export const Holder = z.enum(['branch', 'staff', 'vehicle', 'event'])

const RenewalStepKey = z.enum(['documents', 'apply', 'pay', 'upload'])

/**
 * Something to look at on a line that is otherwise in order. refresher_due: a year since the food safety course.
 * insurance_short: the health insurance ends before the work permit. firm_missing: the contract names no approved firm.
 * in_charge_grace: the certified person in charge left, and the days to replace them are running.
 */
export const ItemWarning = z.enum(['refresher_due', 'insurance_short', 'firm_missing', 'in_charge_grace'])
export type ItemWarning = z.infer<typeof ItemWarning>

export const ComplianceItem = z.object({
  id: Id,
  branchId: Id,
  ruleKey: z.string().nullable(),
  title: Text,
  category: z.string(),
  authority: Text.nullable(),
  kind: z.enum(['paper', 'duty']),
  holder: Holder,
  holderName: z.string(),
  essential: z.boolean(),
  needsCheck: z.boolean(),
  state: ItemState,
  dismissedReason: z.string().nullable(),
  number: z.string().nullable(),
  issuedOn: IsoDate.nullable(),
  expiresOn: IsoDate.nullable(),
  daysLeft: z.number().nullable(),
  responsibleUserId: Id.nullable(),
  responsibleName: z.string().nullable(),
  fileIds: z.array(Id),
  /** The approved company, on a contract. */
  firm: z.string().nullable(),
  warnings: z.array(ItemWarning),
})
export type ComplianceItem = z.infer<typeof ComplianceItem>

export const ComplianceItemDetail = ComplianceItem.extend({
  who: Text.nullable(),
  documents: z.array(Text),
  consequence: Text.nullable(),
  ruleNote: Text.nullable(),
  source: z.string().nullable(),
  confidence: z.enum(['official', 'reported', 'unclear']).nullable(),
  renewMonths: z.number().nullable(),
  /** The date asked is the day it was fitted: the end date is worked out from it. */
  countsFromIssue: z.boolean(),
  /** For the music licence: the reported fee by seats, and the most a venue with a DJ pays. */
  musicFee: z
    .object({ bySeats: z.array(z.object({ upTo: z.int(), fils: z.int() })), djCapFils: z.int() })
    .nullable(),
  leadDays: z.number(),
  note: z.string().nullable(),
  records: z.array(
    z.object({
      id: Id,
      number: z.string().nullable(),
      issuedOn: IsoDate.nullable(),
      expiresOn: IsoDate.nullable(),
      firm: z.string().nullable(),
      note: z.string().nullable(),
      fileIds: z.array(Id),
      recordedByName: z.string(),
      recordedAt: IsoDateTime,
    }),
  ),
  steps: z.array(
    z.object({
      key: RenewalStepKey,
      name: Text,
      done: z.boolean(),
      doneByName: z.string().nullable(),
      doneAt: IsoDateTime.nullable(),
    }),
  ),
})
export type ComplianceItemDetail = z.infer<typeof ComplianceItemDetail>

export const BranchReadiness = z.object({
  ready: z.boolean(),
  missing: z.number(),
  expired: z.number(),
  dueSoon: z.number(),
  missedToday: z.number(),
  failedOpen: z.number(),
  overdueViolations: z.number(),
})
export type BranchReadiness = z.infer<typeof BranchReadiness>

export const Overview = z.object({
  setUp: z.boolean(),
  questions: z.array(z.object({ key: z.string(), answer: z.boolean() })),
  /** Things this emirate does not allow at all. */
  bans: z.array(Text),
  readiness: BranchReadiness,
  items: z.array(ComplianceItem),
  people: z.array(z.object({ id: Id, name: z.string() })),
  /** The grade of the last visit, when it is too low for municipality permits. */
  lowGrade: z.string().nullable(),
  /** People whose health insurance in the staff file ends before their work permit does. */
  uncovered: z.array(z.object({ name: z.string(), permitUntil: IsoDate, insuredUntil: IsoDate.nullable() })),
})
export type Overview = z.infer<typeof Overview>

export const AnswersInput = z.object({ answers: z.record(z.string(), z.boolean()) })

export const NewItemInput = z
  .object({
    /** An entry from the rule book for a person, vehicle or event, or leave out for your own. */
    ruleKey: z.string().max(60).nullish(),
    title: OptionalText,
    holderName: z.string().trim().max(120).default(''),
    leadDays: z.int().min(0).max(365).default(30),
  })
  .refine((v) => v.ruleKey || v.title, { path: ['title'], message: 'Give it a name' })

export const ComplianceItemInput = z.object({
  responsibleUserId: Id.nullable(),
  note: OptionalText,
  /** Why the branch does not need it. Empty means it does. */
  dismissedReason: OptionalText,
})

export const RecordInput = z
  .object({
    number: OptionalText,
    issuedOn: IsoDate.nullish(),
    expiresOn: IsoDate.nullish(),
    firm: OptionalText,
    note: OptionalText,
    fileIds: Files,
  })
  .refine((v) => !v.issuedOn || !v.expiresOn || v.expiresOn >= v.issuedOn, {
    path: ['expiresOn'],
    message: 'The expiry date is before the issue date',
  })
export type RecordInput = z.infer<typeof RecordInput>

export const Addable = z.object({
  ruleKey: z.string(),
  title: Text,
  holder: Holder,
  authority: Text,
})
export type Addable = z.infer<typeof Addable>

// ----- Food safety checks -----

export const CheckKindKey = z.enum([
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
])
export type CheckKindKey = z.infer<typeof CheckKindKey>
export const EquipmentKindKey = z.enum([
  'fridge',
  'freezer',
  'hot_holding',
  'fryer',
  'thermometer',
  'grease_trap',
  'water_tank',
  'other',
])
export type EquipmentKindKey = z.infer<typeof EquipmentKindKey>
const Storage = z.enum(['chilled', 'frozen', 'hot', 'ambient'])

export const Limits = z.object({ maxTenthC: z.int().optional(), minTenthC: z.int().optional() })
export type Limits = z.infer<typeof Limits>

export const LogInput = z.object({
  kind: CheckKindKey,
  planId: Id.nullish(),
  dueAt: IsoDateTime.nullish(),
  equipmentId: Id.nullish(),
  subject: OptionalText,
  tempTenthC: Tenth.nullish(),
  /** For checks answered with yes or no. */
  passed: z.boolean().nullish(),
  /** Cooling: the start, the reading after 2 hours, or the end. */
  stage: z.enum(['start', 'mid', 'end']).nullish(),
  roomTemperature: z.boolean().optional(),
  /** Thawing: how. */
  method: z.enum(['fridge', 'cold_water']).nullish(),
  /** Cooling: the person says this is a newly cooked batch, not the food that was reheated. */
  freshBatch: z.boolean().optional(),
  /** Reheating: how long it took. */
  minutes: z.int().min(0).max(1440).nullish(),
  storage: Storage.nullish(),
  correctiveAction: OptionalText,
  note: OptionalText,
  fileIds: Files,
  /** Where the tablet was, kept only when the branch asks for it (GU63: "location where required"). */
  position: z
    .object({
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
      accuracyM: z.number().min(0).max(100_000),
    })
    .nullish(),
  /** An uploaded drawing of the person's signature. Only those who may see records can open it. */
  signatureId: Id.nullish(),
  followsId: Id.nullish(),
  recheckOf: Id.nullish(),
  correctsId: Id.nullish(),
  correctionReason: OptionalText,
  /** What the device is, such as "Kitchen tablet". A paired device is also known by its id. */
  deviceName: OptionalText,
  /** The device's own clock. Kept beside the server's time, never instead of it. */
  deviceAt: IsoDateTime.nullish(),
})
export type LogInput = z.input<typeof LogInput>

export const CheckEntry = z.object({
  id: Id,
  kind: CheckKindKey,
  title: Text,
  equipmentId: Id.nullable(),
  equipmentName: z.string().nullable(),
  planId: Id.nullable(),
  subject: z.string().nullable(),
  dueAt: IsoDateTime.nullable(),
  businessDay: IsoDate,
  tempTenthC: z.number().nullable(),
  stage: z.string().nullable(),
  result: z.enum(['ok', 'fail']),
  problem: z.string().nullable(),
  correctiveAction: z.string().nullable(),
  note: z.string().nullable(),
  fileIds: z.array(Id),
  userName: z.string(),
  deviceName: z.string().nullable(),
  deviceAt: IsoDateTime.nullable(),
  recordedAt: IsoDateTime,
  correctsId: Id.nullable(),
  correctedById: Id.nullable(),
  correctionReason: z.string().nullable(),
  recheckOf: Id.nullable(),
  followsId: Id.nullable(),
  position: z.object({ lat: z.number(), lng: z.number(), accuracyM: z.number() }).nullable().optional(),
})
export type CheckEntry = z.infer<typeof CheckEntry>

export const MissedCheck = z.object({
  planId: Id,
  kind: CheckKindKey,
  title: Text,
  equipmentName: z.string().nullable(),
  dueAt: IsoDateTime,
})
export type MissedCheck = z.infer<typeof MissedCheck>

export const Task = z.object({
  planId: Id,
  kind: CheckKindKey,
  title: Text,
  equipmentId: Id.nullable(),
  equipmentName: z.string().nullable(),
  /** Null for checks that come every so many days. */
  dueAt: IsoDateTime.nullable(),
  dueOn: IsoDate,
  status: z.enum(['due', 'later', 'missed', 'done', 'failed']),
})
export type Task = z.infer<typeof Task>

export const Today = z.object({
  businessDay: IsoDate,
  tasks: z.array(Task),
  rechecks: z.array(
    z.object({
      logId: Id,
      kind: CheckKindKey,
      title: Text,
      equipmentId: Id.nullable(),
      subject: z.string().nullable(),
      tempTenthC: z.number().nullable(),
      dueAt: IsoDateTime,
    }),
  ),
  coolings: z.array(
    z.object({
      logId: Id,
      food: z.string(),
      startedAt: IsoDateTime,
      next: z.enum(['mid', 'end']),
      nextBy: IsoDateTime,
      roomTemperature: z.boolean(),
    }),
  ),
  /** Food outside temperature control or thawing, with the time by which it is cooked or thrown away. */
  timers: z.array(
    z.object({
      logId: Id,
      kind: z.enum(['holding', 'thawing']),
      food: z.string(),
      storage: Storage.nullable(),
      startedAt: IsoDateTime,
      discardBy: IsoDateTime,
    }),
  ),
  equipment: z.array(z.object({ id: Id, kind: EquipmentKindKey, name: z.string() })),
  /** The tablet says where it is with each record. Off until the branch switches it on. */
  recordPosition: z.boolean().default(false),
  /** Where the authority expects a number of delivery checks a day. Null elsewhere. */
  receiving: z.object({ done: z.int(), expected: z.int() }).nullable().default(null),
  limits: z.record(z.string(), Limits),
  /** Name of every check, and whether it reads a temperature or a yes or no. */
  kinds: z.record(
    z.string(),
    z.object({ name: Text, reads: z.enum(['temperature', 'pass', 'cooling', 'timer']) }),
  ),
  actions: z.record(z.string(), z.array(Text)),
})
export type Today = z.infer<typeof Today>

const Period = z.object({
  from: IsoDate,
  to: IsoDate,
  kind: CheckKindKey.optional(),
  equipmentId: Id.optional(),
})

export const Records = z.object({ entries: z.array(CheckEntry), missed: z.array(MissedCheck) })
export type Records = z.infer<typeof Records>

export const EquipmentAdvice = z.enum(['keep', 'watch', 'replace'])
export type EquipmentAdvice = z.infer<typeof EquipmentAdvice>
export const EquipmentReason = z.enum(['cost', 'often', 'days_out', 'old'])
export type EquipmentReason = z.infer<typeof EquipmentReason>

export const Equipment = z.object({
  id: Id,
  kind: EquipmentKindKey,
  name: z.string(),
  location: z.string().nullable(),
  serial: z.string().nullable(),
  serviceEveryMonths: z.number().nullable(),
  active: z.boolean(),
  lastServiceOn: IsoDate.nullable(),
  serviceDueOn: IsoDate.nullable(),
  lastTempTenthC: z.number().nullable(),
  lastCheckedAt: IsoDateTime.nullable(),
  boughtOn: IsoDate.nullable(),
  /** What a new one would cost today. */
  newPriceFils: z.int().nullable(),
  lifeYears: z.int().nullable(),
  /** Of the last twelve months. */
  repairs: z.int(),
  repairCostFils: z.int(),
  daysOut: z.int(),
  advice: EquipmentAdvice,
  reasons: z.array(EquipmentReason),
})
export type Equipment = z.infer<typeof Equipment>

export const EquipmentInput = z.object({
  kind: EquipmentKindKey,
  name: Name,
  location: OptionalText,
  serial: OptionalText,
  serviceEveryMonths: z.int().min(1).max(120).nullish(),
  active: z.boolean().default(true),
  boughtOn: IsoDate.nullish(),
  newPriceFils: z.int().min(1).max(1_000_000_000).nullish(),
  lifeYears: z.int().min(1).max(50).nullish(),
})
export type EquipmentInput = z.input<typeof EquipmentInput>

export const Fryer = z.object({
  equipmentId: Id,
  name: z.string(),
  /** Baskets this oil may fry. Null: the venue has not said. */
  changeAfterBaskets: z.int().nullable(),
  portionsPerBasket: z.int(),
  /** Worked out from the dishes sold since the last change. Null until a change is written down. */
  baskets: z.int().nullable(),
  changedAt: IsoDateTime.nullable(),
  changedBy: z.string().nullable(),
  due: z.boolean(),
  checkedAt: IsoDateTime.nullable(),
  checkPassed: z.boolean().nullable(),
})
export type Fryer = z.infer<typeof Fryer>

export const FryerRuleInput = z.object({
  changeAfterBaskets: z.int().min(1).max(100_000),
  portionsPerBasket: z.int().min(1).max(100),
})
export type FryerRuleInput = z.infer<typeof FryerRuleInput>

export const EquipmentDetail = Equipment.extend({
  limits: Limits,
  readings: z.array(z.object({ at: IsoDateTime, tempTenthC: z.number(), result: z.enum(['ok', 'fail']) })),
  events: z.array(
    z.object({
      id: Id,
      kind: z.enum(['service', 'repair', 'note']),
      onDate: IsoDate,
      note: z.string().nullable(),
      fileIds: z.array(Id),
      recordedByName: z.string(),
      costFils: z.int().nullable(),
      daysOut: z.int().nullable(),
    }),
  ),
})

export const EquipmentEventInput = z.object({
  kind: z.enum(['service', 'repair', 'note']),
  onDate: IsoDate,
  note: OptionalText,
  fileIds: Files,
  costFils: z.int().min(0).max(1_000_000_000).nullish(),
  /** Days it could not be used. */
  daysOut: z.int().min(0).max(366).nullish(),
})

const Hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
export const Plan = z.object({
  id: Id,
  kind: CheckKindKey,
  title: Text,
  equipmentName: z.string().nullable(),
  times: z.array(z.string()),
  days: z.array(z.number()),
  everyDays: z.number().nullable(),
})
export type Plan = z.infer<typeof Plan>
export const PlanInput = z.object({
  times: z.array(Hhmm).max(24).default([]),
  days: z.array(z.int().min(0).max(6)).max(7).default([]),
  everyDays: z.int().min(1).max(366).nullish(),
})
export const NewPlanInput = z.object({ kind: z.enum(['cleaning']), title: Name, weekly: z.boolean() })

export const LimitsView = z.array(
  z.object({
    kind: CheckKindKey,
    name: Text,
    legal: Limits,
    own: Limits,
    source: z.string(),
    confidence: z.enum(['official', 'reported', 'unclear']),
  }),
)

export const Chemical = z.object({
  id: Id,
  name: z.string(),
  usedFor: z.string().nullable(),
  dilution: z.string().nullable(),
  supplier: z.string().nullable(),
  hazard: z.string().nullable(),
  sdsFileId: Id.nullable(),
  active: z.boolean(),
})
export type Chemical = z.infer<typeof Chemical>
export const ChemicalInput = z.object({
  name: Name,
  usedFor: OptionalText,
  dilution: OptionalText,
  supplier: OptionalText,
  hazard: OptionalText,
  sdsFileId: Id.nullish(),
  active: z.boolean().default(true),
})
export type ChemicalInput = z.input<typeof ChemicalInput>

// ----- Traceability and recall -----

export const Batch = z.object({
  id: Id,
  branchId: Id,
  supplierName: z.string().nullable(),
  supplierNameAr: z.string().nullable(),
  ingredientName: z.string().nullable(),
  ingredientNameAr: z.string().nullable(),
  batchCode: z.string().nullable(),
  /** In thousandths of the base unit. */
  qty: z.number(),
  baseUnit: z.enum(['g', 'ml', 'pc']).nullable(),
  receivedOn: IsoDate,
  expiresOn: IsoDate.nullable(),
  temperatureTenthC: z.number().nullable(),
  tooWarm: z.boolean(),
  blocked: z.boolean(),
  expired: z.boolean(),
})
export type Batch = z.infer<typeof Batch>

export const RecallActionInput = z.object({
  action: z.enum(['counted', 'returned', 'disposed', 'authority_told', 'guests_told', 'note', 'released']),
  qty: z.int().min(0).nullish(),
  note: OptionalText,
})

export const BatchDetail = Batch.extend({
  /** Who is told when the food is unsafe, in the branch’s emirate. */
  authority: Text.optional(),
  /** The days it was probably used on, and what was sent to the kitchen then. */
  usedFrom: IsoDate,
  usedTo: IsoDate,
  days: z.array(
    z.object({
      businessDay: IsoDate,
      orders: z.number(),
      items: z.array(
        z.object({
          menuItemId: Id.nullable(),
          name: Text.nullable(),
          qty: z.number(),
          /** The dish has no recipe, so it cannot be ruled out. */
          noRecipe: z.boolean().optional(),
        }),
      ),
    }),
  ),
  orderIds: z.array(Id),
  /** The same supplier batch in other branches. */
  elsewhere: z.array(Batch),
  recall: z
    .object({
      reason: z.string(),
      blockedByName: z.string(),
      blockedAt: IsoDateTime,
      releasedAt: IsoDateTime.nullable(),
      actions: z.array(
        z.object({
          action: z.string(),
          qty: z.number().nullable(),
          note: z.string().nullable(),
          byName: z.string(),
          at: IsoDateTime,
        }),
      ),
    })
    .nullable(),
})
export type BatchDetail = z.infer<typeof BatchDetail>

/** A guest who was served while the batch was in use. */
export const RecallContact = z.object({
  guestId: Id,
  name: z.string(),
  phone: z.string().nullable(),
  language: z.enum(['en', 'ar']),
  lastOn: IsoDate,
})
export type RecallContact = z.infer<typeof RecallContact>

export const DayTrace = z.object({
  items: z.array(z.object({ menuItemId: Id, name: Text, qty: z.number() })),
  batches: z.array(Batch),
})

// ----- Incidents -----

export const IncidentKindKey = z.enum([
  'food_poisoning',
  'allergic_reaction',
  'foreign_object',
  'injury',
  'complaint',
])
export type IncidentKindKey = z.infer<typeof IncidentKindKey>

export const IncidentGuide = z.object({
  kind: IncidentKindKey,
  name: Text,
  steps: z.array(Text),
  facts: z.array(z.object({ key: z.string(), label: Text })),
  followUp: z.array(Text),
})
export type IncidentGuide = z.infer<typeof IncidentGuide>

export const IncidentInput = z.object({
  kind: IncidentKindKey,
  happenedAt: IsoDateTime,
  summary: z.string().trim().min(1).max(2000),
  guestName: OptionalText,
  guestPhone: OptionalText,
  orderRef: OptionalText,
  facts: z.record(z.string(), z.string().max(2000)).default({}),
})
export type IncidentInput = z.input<typeof IncidentInput>

export const Incident = z.object({
  id: Id,
  number: z.number(),
  kind: IncidentKindKey,
  happenedAt: IsoDateTime,
  summary: z.string(),
  guestName: z.string().nullable(),
  guestPhone: z.string().nullable(),
  orderRef: z.string().nullable(),
  facts: z.record(z.string(), z.string()),
  stepsDone: z.array(z.number()),
  status: z.enum(['open', 'closed']),
  notes: z.array(
    z.object({ id: Id, text: z.string(), fileIds: z.array(Id), byName: z.string(), at: IsoDateTime }),
  ),
})
export type Incident = z.infer<typeof Incident>

export const IncidentUpdate = z.object({
  stepsDone: z.array(z.int().min(0).max(30)).optional(),
  facts: z.record(z.string(), z.string().max(2000)).optional(),
  note: OptionalText,
  fileIds: Files,
  status: z.enum(['open', 'closed']).optional(),
})

export const IncidentList = z.object({
  guides: z.array(IncidentGuide),
  contacts: z.array(z.object({ number: z.string(), name: Text })),
  incidents: z.array(Incident),
})

// ----- Inspections -----

export const ViolationInput = z.object({
  text: z.string().trim().min(1).max(1000),
  severity: z.enum(['minor', 'major', 'critical']),
  deadline: IsoDate.nullish(),
  fineFils: PositiveFils.default(0),
  photoIds: Files,
  /** Who will put it right. */
  assigneeName: OptionalText,
})
export const VisitInput = z.object({
  visitedOn: IsoDate,
  authority: Name,
  inspector: OptionalText,
  result: z.enum(['passed', 'conditions', 'failed']),
  score: z.int().min(0).max(100).nullish(),
  grade: OptionalText,
  note: OptionalText,
  fileIds: Files,
  /** The words of the paper, typed or read from a photo, so that it can be found again. */
  reportText: z.string().trim().max(40_000).nullish(),
  violations: z.array(ViolationInput).max(50).default([]),
})
export type VisitInput = z.input<typeof VisitInput>

export const Violation = z.object({
  id: Id,
  text: z.string(),
  severity: z.enum(['minor', 'major', 'critical']),
  deadline: IsoDate.nullable(),
  fineFils: z.number(),
  photoIds: z.array(Id),
  status: z.enum(['open', 'closed']),
  overdue: z.boolean(),
  closedNote: z.string().nullable(),
  closedByName: z.string().nullable(),
  closedAt: IsoDateTime.nullable(),
  proofIds: z.array(Id),
  assigneeName: z.string().nullable(),
})
export type Violation = z.infer<typeof Violation>

export const Visit = z.object({
  id: Id,
  branchId: Id,
  reportText: z.string().nullable(),
  visitedOn: IsoDate,
  authority: z.string(),
  inspector: z.string().nullable(),
  result: z.enum(['passed', 'conditions', 'failed']),
  score: z.number().nullable(),
  grade: z.string().nullable(),
  note: z.string().nullable(),
  fileIds: z.array(Id),
  recordedByName: z.string(),
  violations: z.array(Violation),
})
export type Visit = z.infer<typeof Visit>

export const VisitSearch = z.object({
  /** Looked for in the words of the paper, the note, the inspector and the remarks. */
  text: z.string().trim().max(200).optional(),
  authority: z.string().trim().max(200).optional(),
  from: IsoDate.optional(),
  to: IsoDate.optional(),
  /** Every branch the person may see, not only this one. */
  everyBranch: z.enum(['yes']).optional(),
})

export const ViolationPlan = z.object({
  assigneeName: OptionalText,
  deadline: IsoDate.nullish(),
})

/** What a model made of a photo of the paper. A person checks it before anything is saved. */
export const ReportRead = z.object({
  text: z.string(),
  authority: z.string(),
  visitedOn: IsoDate.nullable(),
  grade: z.string(),
  score: z.number().nullable(),
  remarks: z.array(
    z.object({
      text: z.string(),
      severity: z.enum(['minor', 'major', 'critical']),
      deadline: IsoDate.nullable(),
    }),
  ),
})
export type ReportRead = z.infer<typeof ReportRead>

export const ShelfRow = z.object({
  key: z.string(),
  group: z.enum(REPORT_GROUPS),
  page: z.string(),
  goes: z.enum(['by_hand', 'shown', 'provider']),
  /** The month, year end or tax period this is about. Null: there is no period. */
  period: z.string().nullable(),
  dueOn: IsoDate.nullable(),
  status: z.enum(['done', 'due', 'late', 'no_date', 'when_asked']),
  /** Whether the person may tick it done here. */
  canMark: z.boolean(),
  doneByName: z.string().nullable(),
})
export type ShelfRow = z.infer<typeof ShelfRow>

export const ReportMark = z.object({ period: z.string().min(1).max(40), done: z.boolean() })

export const ReportReading = z.object({
  id: Id,
  status: z.enum(['waiting', 'working', 'done', 'failed']),
  problem: z.string().nullable(),
  result: ReportRead.nullable(),
})

export const CloseViolationInput = z.object({
  note: z.string().trim().min(1).max(1000),
  proofIds: Files,
})

// ----- HACCP plan -----

export const HazardKindKey = z.enum(['biological', 'chemical', 'physical', 'allergen'])
const Rating1to3 = z.int().min(1).max(3)
const Long = z.string().trim().max(500).default('')

export const HaccpStepInput = z.object({
  position: z.int().min(0).max(1000).default(0),
  step: z.string().trim().min(1).max(120),
  hazardKind: HazardKindKey,
  hazard: z.string().trim().min(1).max(500),
  likelihood: Rating1to3.nullable().default(null),
  severity: Rating1to3.nullable().default(null),
  control: Long,
  isCcp: z.boolean().default(false),
  criticalLimit: Long,
  monitoring: Long,
  correctiveAction: Long,
  verification: Long,
  removed: z.boolean().default(false),
})
export type HaccpStepInput = z.input<typeof HaccpStepInput>

export const HaccpStep = z.object({
  id: Id,
  position: z.int(),
  step: z.string(),
  hazardKind: HazardKindKey,
  hazard: z.string(),
  likelihood: z.int().nullable(),
  severity: z.int().nullable(),
  control: z.string(),
  isCcp: z.boolean(),
  criticalLimit: z.string(),
  monitoring: z.string(),
  correctiveAction: z.string(),
  verification: z.string(),
})
export type HaccpStep = z.infer<typeof HaccpStep>

export const HaccpPlan = z.object({
  steps: z.array(HaccpStep),
  /** Steps whose analysis is not finished. The plan cannot be signed off with any. */
  unfinished: z.array(Id),
  reviews: z.array(
    z.object({ id: Id, reviewedByName: z.string(), reviewedAt: IsoDateTime, note: z.string().nullable() }),
  ),
  /** Changed since it was last signed off. */
  changed: z.boolean(),
})
export type HaccpPlan = z.infer<typeof HaccpPlan>

// ----- Contractors, illness, cameras and the rating -----

export const ContractorKind = z.enum([
  'pest',
  'grease_trap',
  'water_tank',
  'used_oil',
  'hood',
  'fire',
  'other',
])
export const ContractorVisitInput = z.object({
  kind: ContractorKind,
  contractor: Name,
  technician: OptionalText,
  visitedOn: IsoDate,
  findings: OptionalText,
  nextDueOn: IsoDate.nullish(),
  fileIds: Files,
})
export const ContractorVisit = z.object({
  id: Id,
  kind: ContractorKind,
  contractor: z.string(),
  technician: z.string().nullable(),
  visitedOn: IsoDate,
  findings: z.string().nullable(),
  nextDueOn: IsoDate.nullable(),
  fileIds: z.array(Id),
  recordedByName: z.string(),
})
export type ContractorVisit = z.infer<typeof ContractorVisit>

export const IllnessAction = z.enum(['excluded', 'restricted', 'no_restriction'])
export const IllnessInput = z.object({
  person: Name,
  symptoms: z.string().trim().min(1).max(500),
  reportedOn: IsoDate,
  action: IllnessAction,
})
export const IllnessReturnInput = z.object({ returnedOn: IsoDate, note: OptionalText, fileIds: Files })
export const Illness = z.object({
  id: Id,
  person: z.string(),
  symptoms: z.string(),
  reportedOn: IsoDate,
  action: IllnessAction,
  recordedByName: z.string(),
  returned: z
    .object({ returnedOn: IsoDate, note: z.string().nullable(), fileIds: z.array(Id), byName: z.string() })
    .nullable(),
})
export type Illness = z.infer<typeof Illness>

export const CameraFlagInput = z.object({
  flaggedAt: IsoDateTime,
  what: z.string().trim().min(1).max(500),
  correctiveAction: z.string().trim().min(1).max(500),
})
export const CameraFlags = z.object({
  /** This many in one day is warned about. */
  warnAt: z.int(),
  today: z.int(),
  flags: z.array(
    z.object({
      id: Id,
      flaggedAt: IsoDateTime,
      what: z.string(),
      correctiveAction: z.string(),
      recordedByName: z.string(),
    }),
  ),
})
export type CameraFlags = z.infer<typeof CameraFlags>

export const RatingInput = z.object({
  level: z.int().min(1).max(4),
  link: z
    .url({ protocol: /^https?$/ })
    .max(500)
    .nullish(),
  awardedOn: IsoDate,
})
export const Rating = z.object({
  level: z.int(),
  link: z.string().nullable(),
  awardedOn: IsoDate,
})
export type Rating = z.infer<typeof Rating>

// ----- Alcohol and shisha -----

export const ServeKind = z.enum(['alcohol', 'shisha'])
export type ServeKind = z.infer<typeof ServeKind>
export const ServeReason = z.enum([
  'emirate_ban',
  'not_licensed',
  'licence_missing',
  'licence_expired',
  'outside_hours',
  'dry_day',
  'not_in_delivery',
  'not_self_order',
  'no_food',
])
export type ServeReason = z.infer<typeof ServeReason>

export const MayServe = z.object({
  allowed: z.boolean(),
  reason: ServeReason.nullable(),
  minAge: z.number(),
})
export type MayServe = z.infer<typeof MayServe>

export const ServingSettings = z.object({
  /** As written in the licence. Empty: no limit set. */
  alcoholFrom: Hhmm.nullable().default(null),
  alcoholTo: Hhmm.nullable().default(null),
  /** Days of the week with hours of their own, as the licence gives them. 0 is Sunday. */
  alcoholWeek: z
    .array(z.object({ day: z.int().min(0).max(6), from: Hhmm, to: Hhmm }))
    .max(7)
    .default([]),
  /** A later end the authority granted for one day. */
  alcoholExtensions: z
    .array(z.object({ date: IsoDate, until: Hhmm }))
    .max(50)
    .default([]),
  /** Abu Dhabi: when food is served. Alcohol is sold only with food available. Empty: not said. */
  foodFrom: Hhmm.nullable().default(null),
  foodTo: Hhmm.nullable().default(null),
  /** Days the authority has announced without alcohol. */
  dryDays: z.array(IsoDate).max(100).default([]),
  /** Where it may be served, as the licence says. */
  alcoholAreas: z.string().max(500).default(''),
  /** Alcohol only at tables of areas marked as covered by the licence. */
  alcoholLicensedAreasOnly: z.boolean().default(false),
  /** Orders by phone or from the website, collected by the guest. Unanswered means no. */
  alcoholPickup: z.enum(['unasked', 'allow', 'block']).default('unasked'),
  /** Guests ordering alcohol by themselves, by table QR code or kiosk. Unanswered means no. */
  alcoholSelfOrder: z.enum(['unasked', 'allow', 'block']).default('unasked'),
  /** A special licence allows shisha outside 10:00 to midnight. */
  shishaSpecialHours: z.boolean().default(false),
  shishaFrom: Hhmm.nullable().default(null),
  shishaTo: Hhmm.nullable().default(null),
  shishaAreas: z.string().max(500).default(''),
  /** This year's Ramadan as the circular announced it. Null: not confirmed, nothing is applied. */
  ramadan: z
    .object({
      from: IsoDate,
      to: IsoDate,
      /** Dubai: no live music or DJ. */
      noLiveMusic: z.boolean().default(false),
      /** Sharjah: no dine-in between these hours (the fast), and takeaway only with the permit. */
      dineInClosedFrom: Hhmm.nullable().default(null),
      dineInClosedTo: Hhmm.nullable().default(null),
      /** Dubai: the circular closes nightclubs. */
      nightclubsClosed: z.boolean().default(false),
      /** Sharjah: sunset, from which the time food may be displayed is worked out. */
      iftarAt: Hhmm.nullable().default(null),
    })
    .nullable()
    .default(null),
})
export type ServingSettings = z.infer<typeof ServingSettings>

const RefusalReason = z.enum(['under_age', 'no_id', 'intoxicated', 'outside_hours', 'outside_area'])
export const IdCheckInput = z
  .object({
    kind: ServeKind,
    outcome: z.enum(['passed', 'refused']),
    document: z.enum(['emirates_id', 'passport', 'driving_licence', 'gcc_id', 'none']),
    reason: RefusalReason.nullish(),
    orderRef: OptionalText,
  })
  .refine((v) => v.outcome === 'passed' || v.reason, { path: ['reason'], message: 'Choose a reason' })
  .refine((v) => v.outcome !== 'passed' || v.document !== 'none', {
    path: ['document'],
    message: 'Choose the document you saw',
  })

export const IdCheck = z.object({
  id: Id,
  kind: ServeKind,
  outcome: z.enum(['passed', 'refused']),
  document: z.string(),
  reason: z.string().nullable(),
  orderRef: z.string().nullable(),
  userName: z.string(),
  at: IsoDateTime,
})
export type IdCheck = z.infer<typeof IdCheck>

export const Serving = z.object({
  alcohol: MayServe,
  shisha: MayServe,
  settings: ServingSettings,
  /** Sharjah in Ramadan: food may be displayed from this time, by the iftar typed in the settings. */
  displayFrom: Hhmm.nullable(),
  /** The closed glass cases it goes in are at least this high. */
  displayCaseCm: z.int(),
  checks: z.array(IdCheck),
})

// ----- Inspection mode -----

export const OilCollectionInput = z.object({
  collectedOn: IsoDate,
  /** In thousandths of a litre. */
  litresMilli: z.int().min(1).max(100_000_000),
  manifestNo: Name,
  collector: Name,
  note: OptionalText,
  fileIds: Files,
})
export type OilCollectionInput = z.input<typeof OilCollectionInput>
export const OilCollection = z.object({
  id: Id,
  collectedOn: IsoDate,
  litresMilli: z.int(),
  manifestNo: z.string(),
  collector: z.string(),
  note: z.string().nullable(),
  fileIds: z.array(Id),
  recordedByName: z.string(),
})
export type OilCollection = z.infer<typeof OilCollection>

export const WASTE_FRACTIONS = ['food', 'paper_cardboard', 'plastic', 'glass', 'metal', 'general'] as const
export const WasteFraction = z.enum(WASTE_FRACTIONS)
export type WasteFraction = z.infer<typeof WasteFraction>

export const SortedWasteInput = z
  .object({
    weighedOn: IsoDate,
    fraction: WasteFraction,
    /** In thousandths of a gram. Minus takes a wrong weight back. */
    qtyMilli: z.int().min(-10_000_000_000).max(10_000_000_000),
    collector: OptionalText,
    note: OptionalText,
  })
  .refine((w) => w.qtyMilli !== 0, { path: ['qtyMilli'], message: 'required' })
  .refine((w) => w.qtyMilli > 0 || !!w.note, { path: ['note'], message: 'required' })
export type SortedWasteInput = z.input<typeof SortedWasteInput>

export const SortedWaste = z.object({
  entries: z.array(
    z.object({
      id: Id,
      weighedOn: IsoDate,
      fraction: WasteFraction,
      qtyMilli: z.int(),
      collector: z.string().nullable(),
      note: z.string().nullable(),
      recordedByName: z.string(),
    }),
  ),
  /** The weight of each fraction in the period. */
  totals: z.array(z.object({ fraction: WasteFraction, qtyMilli: z.int() })),
})
export type SortedWaste = z.infer<typeof SortedWaste>

export const AlcoholReport = z.object({
  /** One row a line sold. Credit notes are their own rows with minus figures. Quantities in thousandths. */
  sales: z.array(
    z.object({
      id: Id,
      soldAt: IsoDateTime,
      businessDay: IsoDate,
      documentNumber: z.string(),
      credit: z.boolean(),
      name: z.string(),
      nameAr: z.string().nullable(),
      qty: z.int(),
      netFils: z.int(),
      vatFils: z.int(),
    }),
  ),
  received: z.array(
    z.object({
      id: Id,
      receivedOn: IsoDate,
      name: z.string(),
      nameAr: z.string().nullable(),
      supplierName: z.string().nullable(),
      qty: z.int(),
      baseUnit: z.enum(['g', 'ml', 'pc']).nullable(),
    }),
  ),
  /** In stock now, not at the end of the period. */
  stock: z.array(
    z.object({
      ingredientId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      qty: z.int(),
      baseUnit: z.enum(['g', 'ml', 'pc']),
    }),
  ),
})
export type AlcoholReport = z.infer<typeof AlcoholReport>

export const Inspection = z.object({
  oilCollections: z.array(OilCollection),
  from: IsoDate,
  to: IsoDate,
  generatedAt: IsoDateTime,
  readiness: BranchReadiness,
  items: z.array(ComplianceItem),
  records: Records,
  equipment: z.array(Equipment),
  incidents: z.array(Incident),
  visits: z.array(Visit),
  batches: z.array(Batch),
  chemicals: z.array(Chemical),
  idChecks: z.array(IdCheck),
  /** Pest control, grease trap, water tank and other firms. */
  firms: z.array(ContractorVisit),
  /** Food handlers who reported being ill. */
  illnesses: z.array(Illness),
  haccp: HaccpPlan,
  waste: SortedWaste,
  /** What is on sale, with its allergens and calories. */
  dishes: z.array(
    z.object({
      id: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      allergens: z.array(z.string()),
      calories: z.int().nullable(),
      calorieMethod: CalorieMethod.nullable(),
    }),
  ),
  /** Who the venue buys from, with the approval and the licence of each. */
  suppliers: z.array(
    z.object({
      id: Id,
      name: z.string(),
      approval: z.enum(['approved', 'pending', 'suspended']),
      licenceExpiresOn: IsoDate.nullable(),
    }),
  ),
  /** The latest tax invoices. Empty for somebody who may not see tax documents. */
  invoices: z.array(z.object({ id: Id, number: z.string(), issuedAt: IsoDateTime, totalFils: z.int() })),
  /** Drink bought, sold and in stock. Null without a licence, or without the right to see it. */
  alcohol: AlcoholReport.nullable(),
})
export type Inspection = z.infer<typeof Inspection>

const View = 'compliance.view' as const
const Manage = 'compliance.manage' as const
const Record_ = 'compliance.record' as const
const branch = { scope: 'branch' as const }

export const complianceApi = {
  overview: endpoint({
    method: 'GET',
    path: '/compliance/overview',
    summary: 'Licences and permits with their state, and whether the branch could be inspected today',
    access: View,
    ...branch,
    response: Overview,
  }),
  // Not tied to a branch, so it is answered by the cloud, which has every branch's records.
  groupCalendar: endpoint({
    method: 'GET',
    path: '/compliance/calendar',
    summary: 'Licences and permits of every branch the person may see, in one list',
    access: View,
    response: z.object({ readiness: BranchReadiness, items: z.array(ComplianceItem) }),
  }),
  saveAnswers: endpoint({
    method: 'PUT',
    path: '/compliance/answers',
    summary: 'Answer what the branch does, and make its list',
    access: Manage,
    ...branch,
    body: AnswersInput,
    response: Ok,
  }),
  addable: endpoint({
    method: 'GET',
    path: '/compliance/addable',
    summary: 'Permits held per person, vehicle or event',
    access: Manage,
    ...branch,
    response: z.array(Addable),
  }),
  addItem: endpoint({
    method: 'POST',
    path: '/compliance/items',
    summary: 'Add a permit for a person, vehicle or event, or one of your own',
    access: Manage,
    ...branch,
    body: NewItemInput,
    response: z.object({ id: Id }),
  }),
  item: endpoint({
    method: 'GET',
    path: '/compliance/items/:id',
    summary: 'One licence with its history',
    access: View,
    ...branch,
    params: IdParams,
    response: ComplianceItemDetail,
  }),
  updateItem: endpoint({
    method: 'PUT',
    path: '/compliance/items/:id',
    summary: 'Who is responsible, notes, or not needed',
    access: Manage,
    ...branch,
    params: IdParams,
    body: ComplianceItemInput,
    response: Ok,
  }),
  saveRenewalCost: endpoint({
    only: 'cloud',
    method: 'PUT',
    path: '/compliance/items/:id/renewal-cost',
    summary: 'What renewing this licence or permit costs',
    access: Manage,
    params: IdParams,
    body: z.object({ costFils: z.int().min(0).max(100_000_000).nullable() }),
    response: Ok,
  }),
  addRecord: endpoint({
    method: 'POST',
    path: '/compliance/items/:id/records',
    summary: 'Add or renew the certificate. The old one is kept.',
    access: Manage,
    ...branch,
    params: IdParams,
    body: RecordInput,
    response: Ok,
  }),
  setStep: endpoint({
    method: 'PUT',
    path: '/compliance/items/:id/steps',
    summary: 'Tick off a renewal step',
    access: Manage,
    ...branch,
    params: IdParams,
    body: z.object({ step: RenewalStepKey, done: z.boolean() }),
    response: Ok,
  }),

  today: endpoint({
    method: 'GET',
    path: '/compliance/today',
    summary: 'What has to be checked now',
    access: Record_,
    ...branch,
    response: Today,
  }),
  record: endpoint({
    method: 'POST',
    path: '/compliance/logs',
    summary: 'Record a food safety check',
    access: Record_,
    ...branch,
    body: LogInput,
    response: z.object({ id: Id, result: z.enum(['ok', 'fail']), problem: z.string().nullable() }),
  }),
  records: endpoint({
    method: 'GET',
    path: '/compliance/logs',
    summary: 'Food safety records and missed checks of a period',
    access: View,
    ...branch,
    query: Period,
    response: Records,
  }),
  equipment: endpoint({
    method: 'GET',
    path: '/compliance/equipment',
    summary: 'Fridges, freezers and other equipment',
    access: View,
    ...branch,
    response: z.array(Equipment),
  }),
  equipmentDetail: endpoint({
    method: 'GET',
    path: '/compliance/equipment/:id',
    summary: 'Readings and service history of one piece of equipment',
    access: View,
    ...branch,
    params: IdParams,
    query: z.object({ days: z.coerce.number().int().min(1).max(92).default(14) }),
    response: EquipmentDetail,
  }),
  saveEquipment: endpoint({
    method: 'PUT',
    path: '/compliance/equipment/:id',
    summary: 'Add or change equipment. Its checks are planned with it.',
    access: Manage,
    ...branch,
    params: IdParams,
    body: EquipmentInput,
    response: Ok,
  }),
  fryers: endpoint({
    method: 'GET',
    path: '/compliance/fryers',
    summary: 'The oil of each fryer: what it has fried and whether a change is due',
    access: 'compliance.record',
    scope: 'branch',
    response: z.array(Fryer),
  }),
  saveFryerRule: endpoint({
    method: 'PUT',
    path: '/compliance/fryers/:id',
    summary: 'Say when the oil of a fryer is to be changed',
    access: 'compliance.manage',
    scope: 'branch',
    params: IdParams,
    body: FryerRuleInput,
    response: z.array(Fryer),
  }),
  oilChanged: endpoint({
    method: 'POST',
    path: '/compliance/fryers/:id/changed',
    summary: 'Write down that the oil was changed now',
    access: 'compliance.record',
    scope: 'branch',
    params: IdParams,
    response: z.array(Fryer),
  }),
  addEquipmentEvent: endpoint({
    method: 'POST',
    path: '/compliance/equipment/:id/events',
    summary: 'Record a service, repair or note',
    access: Manage,
    ...branch,
    params: IdParams,
    body: EquipmentEventInput,
    response: Ok,
  }),
  plans: endpoint({
    method: 'GET',
    path: '/compliance/plans',
    summary: 'Check schedules',
    access: View,
    ...branch,
    response: z.array(Plan),
  }),
  addPlan: endpoint({
    method: 'POST',
    path: '/compliance/plans',
    summary: 'Add a cleaning task',
    access: Manage,
    ...branch,
    body: NewPlanInput,
    response: Ok,
  }),
  savePlan: endpoint({
    method: 'PUT',
    path: '/compliance/plans/:id',
    summary: 'Change when a check is done',
    access: Manage,
    ...branch,
    params: IdParams,
    body: PlanInput,
    response: Ok,
  }),
  endPlan: endpoint({
    method: 'DELETE',
    path: '/compliance/plans/:id',
    summary: 'Stop a cleaning task',
    access: Manage,
    ...branch,
    params: IdParams,
    response: Ok,
  }),
  limits: endpoint({
    method: 'GET',
    path: '/compliance/limits',
    summary: 'Temperature limits',
    access: View,
    ...branch,
    response: LimitsView,
  }),
  saveLimit: endpoint({
    method: 'PUT',
    path: '/compliance/limits',
    summary: 'Make a limit stricter than the law',
    access: Manage,
    ...branch,
    body: Limits.extend({ kind: CheckKindKey }),
    response: Ok,
  }),
  thawRule: endpoint({
    method: 'GET',
    path: '/compliance/thawing',
    summary: 'Hours within which thawed food is cooked, and whether the venue confirmed them',
    access: View,
    ...branch,
    response: z.object({
      cookWithinHours: z.number(),
      confirmed: z.boolean(),
      source: z.string(),
      confidence: z.enum(['official', 'reported', 'unclear']),
    }),
  }),
  saveThawRule: endpoint({
    method: 'PUT',
    path: '/compliance/thawing',
    summary: 'Set the hours for cooking thawed food',
    access: Manage,
    ...branch,
    body: z.object({ cookWithinHours: z.int().min(1).max(168) }),
    response: Ok,
  }),
  positionRule: endpoint({
    method: 'GET',
    path: '/compliance/record-position',
    summary: 'Whether checks save where the tablet was',
    access: View,
    ...branch,
    response: z.object({ record: z.boolean() }),
  }),
  savePositionRule: endpoint({
    method: 'PUT',
    path: '/compliance/record-position',
    summary: 'Switch saving the position with each check on or off',
    access: Manage,
    ...branch,
    body: z.object({ record: z.boolean() }),
    response: Ok,
  }),
  haccp: endpoint({
    method: 'GET',
    path: '/compliance/haccp',
    summary: 'Hazard analysis and HACCP plan of the branch',
    access: View,
    ...branch,
    response: HaccpPlan,
  }),
  startHaccp: endpoint({
    method: 'POST',
    path: '/compliance/haccp/start',
    summary: 'Start an empty plan with the common steps of a kitchen',
    access: Manage,
    ...branch,
    body: z.object({ language: z.enum(['en', 'ar']) }),
    response: Ok,
  }),
  saveHaccpStep: endpoint({
    method: 'PUT',
    path: '/compliance/haccp/steps/:id',
    summary: 'Add, change or remove a step of the plan',
    access: Manage,
    ...branch,
    params: IdParams,
    body: HaccpStepInput,
    response: Ok,
  }),
  reviewHaccp: endpoint({
    method: 'POST',
    path: '/compliance/haccp/reviews',
    summary: 'Sign off the plan as it stands',
    access: Manage,
    ...branch,
    body: z.object({ note: OptionalText }),
    response: Ok,
  }),
  contractorVisits: endpoint({
    method: 'GET',
    path: '/compliance/contractor-visits',
    summary: 'Visits of pest control, grease trap and other contractors',
    access: View,
    ...branch,
    response: z.array(ContractorVisit),
  }),
  addContractorVisit: endpoint({
    method: 'POST',
    path: '/compliance/contractor-visits',
    summary: 'Record a contractor’s visit',
    access: Record_,
    ...branch,
    body: ContractorVisitInput,
    response: Ok,
  }),
  illnesses: endpoint({
    method: 'GET',
    path: '/compliance/illnesses',
    summary: 'Food handlers who reported being ill',
    access: Manage,
    ...branch,
    response: z.array(Illness),
  }),
  addIllness: endpoint({
    method: 'POST',
    path: '/compliance/illnesses',
    summary: 'Record a food handler who reported being ill',
    access: Manage,
    ...branch,
    body: IllnessInput,
    response: Ok,
  }),
  returnFromIllness: endpoint({
    method: 'POST',
    path: '/compliance/illnesses/:id/return',
    summary: 'Record that somebody came back to handling food',
    access: Manage,
    ...branch,
    params: IdParams,
    body: IllnessReturnInput,
    response: Ok,
  }),
  cameraFlags: endpoint({
    method: 'GET',
    path: '/compliance/camera-flags',
    summary: 'What the kitchen cameras flagged and what was done',
    access: View,
    ...branch,
    response: CameraFlags,
  }),
  addCameraFlag: endpoint({
    method: 'POST',
    path: '/compliance/camera-flags',
    summary: 'Record a camera flag and what was done',
    access: Record_,
    ...branch,
    body: CameraFlagInput,
    response: Ok,
  }),
  saveCameraWarnAt: endpoint({
    method: 'PUT',
    path: '/compliance/camera-flags/warn-at',
    summary: 'Warn at this many flags in a day',
    access: Manage,
    ...branch,
    body: z.object({ warnAt: z.int().min(1).max(10) }),
    response: Ok,
  }),
  rating: endpoint({
    method: 'GET',
    path: '/compliance/rating',
    summary: 'The inspection rating on display',
    access: View,
    ...branch,
    response: z.object({ rating: Rating.nullable() }),
  }),
  saveRating: endpoint({
    method: 'POST',
    path: '/compliance/rating',
    summary: 'Record a new rating',
    access: Manage,
    ...branch,
    body: RatingInput,
    response: Ok,
  }),
  chemicals: endpoint({
    method: 'GET',
    path: '/compliance/chemicals',
    summary: 'Cleaning chemicals and their safety sheets',
    access: Record_,
    ...branch,
    response: z.array(Chemical),
  }),
  saveChemical: endpoint({
    method: 'PUT',
    path: '/compliance/chemicals/:id',
    summary: 'Add or change a chemical',
    access: Manage,
    ...branch,
    params: IdParams,
    body: ChemicalInput,
    response: Ok,
  }),

  batches: endpoint({
    method: 'GET',
    path: '/compliance/batches',
    summary: 'What was received',
    access: View,
    ...branch,
    query: z.object({ search: z.string().max(80).optional() }),
    response: z.array(Batch),
  }),
  batch: endpoint({
    method: 'GET',
    path: '/compliance/batches/:id',
    summary: 'Where a batch went',
    access: View,
    ...branch,
    params: IdParams,
    response: BatchDetail,
  }),
  batchContacts: endpoint({
    method: 'GET',
    path: '/compliance/batches/:id/contacts',
    summary: 'The known guests who may have eaten from a batch, to tell them',
    access: Manage,
    ...branch,
    params: IdParams,
    response: z.array(RecallContact),
  }),
  traceDay: endpoint({
    method: 'GET',
    path: '/compliance/trace',
    summary: 'From a complaint back to the batches in use that day',
    access: View,
    ...branch,
    query: z.object({ day: IsoDate }),
    response: DayTrace,
  }),
  blockBatch: endpoint({
    method: 'POST',
    path: '/compliance/batches/:id/recall',
    summary: 'Block a batch',
    access: Manage,
    ...branch,
    params: IdParams,
    body: z.object({ reason: z.string().trim().min(3).max(500) }),
    response: Ok,
  }),
  recallAction: endpoint({
    method: 'POST',
    path: '/compliance/batches/:id/actions',
    summary: 'Record what was done with a recalled batch',
    access: Manage,
    ...branch,
    params: IdParams,
    body: RecallActionInput,
    response: Ok,
  }),

  incidents: endpoint({
    method: 'GET',
    path: '/compliance/incidents',
    summary: 'Incidents and complaints, with what to do',
    access: View,
    ...branch,
    response: IncidentList,
  }),
  incidentGuides: endpoint({
    method: 'GET',
    path: '/compliance/incident-guides',
    summary: 'What to do when something happens',
    access: Record_,
    ...branch,
    response: IncidentList.pick({ guides: true, contacts: true }),
  }),
  reportIncident: endpoint({
    method: 'POST',
    path: '/compliance/incidents',
    summary: 'Record an incident or complaint',
    access: Record_,
    ...branch,
    body: IncidentInput,
    response: z.object({ id: Id, number: z.number() }),
  }),
  updateIncident: endpoint({
    method: 'PUT',
    path: '/compliance/incidents/:id',
    summary: 'Follow up an incident',
    access: Manage,
    ...branch,
    params: IdParams,
    body: IncidentUpdate,
    response: Ok,
  }),

  oilCollections: endpoint({
    method: 'GET',
    path: '/compliance/oil-collections',
    summary: 'Used cooking oil handed to a licensed collector',
    access: View,
    ...branch,
    response: z.array(OilCollection),
  }),
  addOilCollection: endpoint({
    method: 'POST',
    path: '/compliance/oil-collections',
    summary: 'Record a collection of used cooking oil',
    access: Record_,
    ...branch,
    body: OilCollectionInput,
    response: z.object({ id: Id }),
  }),
  sortedWaste: endpoint({
    method: 'GET',
    path: '/compliance/sorted-waste',
    summary: 'Waste weighed by fraction, with the totals',
    access: View,
    ...branch,
    query: z.object({ from: IsoDate, to: IsoDate }),
    response: SortedWaste,
  }),
  addSortedWaste: endpoint({
    method: 'POST',
    path: '/compliance/sorted-waste',
    summary: 'Record a weighed bin of sorted waste',
    access: Record_,
    ...branch,
    body: SortedWasteInput,
    response: z.object({ id: Id }),
  }),
  alcoholReport: endpoint({
    method: 'GET',
    path: '/compliance/alcohol-report',
    summary: 'Alcohol sold, received and in stock, for the holder of the licence',
    access: 'compliance.alcohol_report',
    ...branch,
    query: z.object({ from: IsoDate, to: IsoDate }),
    response: AlcoholReport,
  }),
  visits: endpoint({
    method: 'GET',
    path: '/compliance/visits',
    summary: 'Inspection visits and violations',
    access: View,
    ...branch,
    query: VisitSearch,
    response: z.array(Visit),
  }),
  reportShelf: endpoint({
    method: 'GET',
    path: '/compliance/reports',
    summary: 'Every ready-made report, when it is due and whether it is done',
    access: View,
    ...branch,
    response: z.array(ShelfRow),
  }),
  markReport: endpoint({
    only: 'cloud',
    method: 'PUT',
    path: '/compliance/reports/:key',
    summary: 'Tick this period’s report as done, or take the tick back',
    access: View,
    ...branch,
    params: z.object({ key: z.string().max(40) }),
    body: ReportMark,
    response: Ok,
  }),
  planViolation: endpoint({
    method: 'PUT',
    path: '/compliance/violations/:id/plan',
    summary: 'Say who puts a remark right, and by when',
    access: Manage,
    ...branch,
    params: IdParams,
    body: ViolationPlan,
    response: Ok,
  }),
  readReport: endpoint({
    method: 'POST',
    path: '/compliance/report-reading',
    summary: 'Read a photo or PDF of an inspection report',
    access: Manage,
    ...branch,
    body: z.object({ fileId: Id }),
    response: z.object({ id: Id }),
  }),
  reportReading: endpoint({
    method: 'GET',
    path: '/compliance/report-reading/:id',
    summary: 'What was read from an inspection report',
    access: Manage,
    ...branch,
    params: IdParams,
    response: ReportReading,
  }),
  addVisit: endpoint({
    method: 'POST',
    path: '/compliance/visits',
    summary: 'Record an inspection visit',
    access: Manage,
    ...branch,
    body: VisitInput,
    response: z.object({ id: Id }),
  }),
  closeViolation: endpoint({
    method: 'PUT',
    path: '/compliance/violations/:id',
    summary: 'Close a violation',
    access: Manage,
    ...branch,
    params: IdParams,
    body: CloseViolationInput,
    response: Ok,
  }),
  inspection: endpoint({
    method: 'GET',
    path: '/compliance/inspection',
    summary: 'Everything an inspector asks for',
    access: View,
    ...branch,
    query: z.object({ from: IsoDate, to: IsoDate }),
    response: Inspection,
  }),

  serving: endpoint({
    method: 'GET',
    path: '/compliance/serving',
    summary: 'Whether alcohol and shisha may be served now',
    access: Record_,
    ...branch,
    response: Serving,
  }),
  saveServing: endpoint({
    method: 'PUT',
    path: '/compliance/serving',
    summary: 'Licence hours, dry days and areas',
    access: Manage,
    ...branch,
    body: ServingSettings,
    response: Ok,
  }),
  addIdCheck: endpoint({
    method: 'POST',
    path: '/compliance/id-checks',
    summary: 'Log an ID check or a refused sale',
    access: Record_,
    ...branch,
    body: IdCheckInput,
    response: Ok,
  }),
}

export * from './report-shelf.ts'
