import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDate, IsoDateTime, Name, Ok, OptionalText, PositiveFils } from '../shared/fields.ts'

import { announcementsApi } from './announcements.ts'
import { costsApi } from './costs.ts'
import { firstDayApi } from './first-day.ts'
import { handoverApi } from './handover.ts'
import { helpApi } from './help.ts'
import { hiringApi } from './hiring.ts'
import { importApi } from './import.ts'
import { Hhmm, Job, Person, TrainingCourse } from './jobs.ts'
import { lessonsApi } from './lessons.ts'
import { notesApi } from './notes.ts'
import { pulseApi } from './pulse.ts'
import { strainApi } from './strain.ts'
import { suggestApi } from './suggest.ts'
import { trainingApi } from './training.ts'

export * from './announcements.ts'
export * from './costs.ts'
export * from './first-day.ts'
export * from './handover.ts'
export * from './help.ts'
export * from './hiring.ts'
export * from './import.ts'
export * from './jobs.ts'
export * from './lessons.ts'
export * from './notes.ts'
export * from './pulse.ts'
export * from './strain.ts'
export * from './suggest.ts'
export * from './training.ts'

/** Public contract of the people module: staff, rota, attendance, leave, payroll, checklists and announcements. */

export const CONTRACT_TYPES = ['full_time', 'part_time', 'temporary', 'flexible'] as const
export const ContractType = z.enum(CONTRACT_TYPES)
/** Only what the wage file, pension and Emiratisation need. */
export const NationalityGroup = z.enum(['uae', 'gcc', 'other'])
export const DOCUMENT_KINDS = [
  'visa',
  'emirates_id',
  'labour_card',
  'passport',
  'health_card',
  'food_training',
  'health_insurance',
  'other',
] as const
export const DocumentKind = z.enum(DOCUMENT_KINDS)
export type DocumentKind = z.infer<typeof DocumentKind>
/** "other" is a kind the company added itself, under payroll rules. */
export const LEAVE_KINDS = [
  'annual',
  'sick',
  'maternity',
  'parental',
  'bereavement',
  'unpaid',
  'other',
] as const
export const LeaveKind = z.enum(LEAVE_KINDS)
export type LeaveKind = z.infer<typeof LeaveKind>

export const Month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)

/* ---------- Staff file ---------- */

export const StaffInput = z
  .object({
    name: Name,
    nameAr: OptionalText,
    /** The person who signs in, if this one does. */
    userId: Id.nullish(),
    job: Job,
    /** Where they usually work. Empty for head office. */
    homeBranchId: Id.nullish(),
    /** Every branch they may be planned in. */
    branchIds: z.array(Id).default([]),
    startDate: IsoDate,
    contractType: ContractType.default('full_time'),
    weeklyHours: z.int().min(1).max(48).default(48),
    dailyHours: z.int().min(1).max(8).default(8),
    /** 0 is Sunday. */
    restDay: z.int().min(0).max(6).default(0),
    /** Works in shifts: night overtime is then not paid at the higher rate. */
    shiftWorker: z.boolean().default(false),
    /** Works outside: the summer midday ban applies. */
    outdoor: z.boolean().default(false),
    nationality: NationalityGroup.nullish(),
    skilled: z.boolean().default(false),
    birthDate: IsoDate.nullish(),
    phone: OptionalText,
    /** Share of the tip and service charge pool when it is split by points. 0 keeps them out of the pool. */
    tipPoints: z.int().min(0).max(100).default(1),
    commissionBp: z.int().min(0).max(5_000).default(0),
  })
  .refine((s) => !s.birthDate || s.birthDate < s.startDate, { path: ['birthDate'], message: 'before_start' })
export type StaffInput = z.infer<typeof StaffInput>

export const StaffDocument = z.object({
  id: Id,
  staffId: Id,
  kind: DocumentKind,
  issuedOn: IsoDate.nullable(),
  expiresOn: IsoDate.nullable(),
  fileId: Id.nullable(),
  hasNumber: z.boolean(),
  /** For training records. */
  course: TrainingCourse.nullable(),
  provider: z.string().nullable(),
})
export type StaffDocument = z.infer<typeof StaffDocument>

export const Staff = z.object({
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  userId: Id.nullable(),
  job: Job,
  homeBranchId: Id.nullable(),
  branchIds: z.array(Id),
  startDate: IsoDate,
  endDate: IsoDate.nullable(),
  contractType: ContractType,
  weeklyHours: z.int(),
  dailyHours: z.int(),
  restDay: z.int(),
  shiftWorker: z.boolean(),
  outdoor: z.boolean(),
  nationality: NationalityGroup.nullable(),
  skilled: z.boolean(),
  birthDate: IsoDate.nullable(),
  phone: z.string().nullable(),
  tipPoints: z.int(),
  commissionBp: z.int(),
  /** Soonest document expiry, for the list. */
  nextExpiry: z.object({ kind: DocumentKind, on: IsoDate }).nullable(),
})
export type Staff = z.infer<typeof Staff>

export const StaffDetail = Staff.extend({ documents: z.array(StaffDocument) })
export type StaffDetail = z.infer<typeof StaffDetail>

export const PayInput = z.object({
  fromDate: IsoDate,
  basicFils: PositiveFils.max(100_000_000),
  housingFils: PositiveFils.max(100_000_000).default(0),
  transportFils: PositiveFils.max(100_000_000).default(0),
  otherFils: PositiveFils.max(100_000_000).default(0),
})
export type PayInput = z.infer<typeof PayInput>

export const BankInput = z.object({
  /** The 14 digit person number from the labour card. */
  labourPersonId: z
    .string()
    .regex(/^\d{1,14}$/, 'digits')
    .nullish(),
  routingCode: z
    .string()
    .regex(/^\d{9}$/, 'nine_digits')
    .nullish(),
  iban: z
    .string()
    .trim()
    .regex(/^AE\d{21}$/, 'iban')
    .nullish(),
  salaryCardNo: z
    .string()
    .regex(/^\d{8,23}$/, 'digits')
    .nullish(),
})
export type BankInput = z.infer<typeof BankInput>

export const Sensitive = z.object({
  pay: z.array(PayInput.extend({ id: Id })),
  bank: BankInput,
  documentNumbers: z.record(Id, z.string()),
})
export type Sensitive = z.infer<typeof Sensitive>

export const DocumentInput = z.object({
  staffId: Id,
  kind: DocumentKind,
  /** Leave out to keep the number that is stored. */
  number: z.string().trim().max(60).nullish(),
  issuedOn: IsoDate.nullish(),
  expiresOn: IsoDate.nullish(),
  fileId: Id.nullish(),
  course: TrainingCourse.nullish(),
  provider: z.string().trim().max(80).nullish(),
})
export type DocumentInput = z.infer<typeof DocumentInput>

/* ---------- Rota ---------- */

export const ShiftInput = z.object({
  /** Empty for an open shift. */
  staffId: Id.nullable(),
  /** The day the shift starts. It may end after midnight. */
  day: IsoDate,
  from: Hhmm,
  to: Hhmm,
  breakMinutes: z.int().min(0).max(240).default(60),
  job: Job,
})
export type ShiftInput = z.infer<typeof ShiftInput>

export const Shift = ShiftInput.extend({
  id: Id,
  branchId: Id,
  minutes: z.int(),
  published: z.boolean(),
})
export type Shift = z.infer<typeof Shift>

export const WARNING_CODES = [
  'alcohol_training',
  'over_day',
  'over_week',
  'no_rest_day',
  'ramadan_hours',
  'on_leave',
  'health_card',
  'midday_ban',
  'overlap',
  'juvenile',
  'alcohol_age',
  'no_break',
  'not_employed',
  'over_3_weeks',
  'overtime_limit',
  'juvenile_day',
] as const
export const RotaWarning = z.object({
  staffId: Id,
  day: IsoDate,
  code: z.enum(WARNING_CODES),
  /** Minutes over, where that says something. */
  minutes: z.int().optional(),
})
export type RotaWarning = z.infer<typeof RotaWarning>

export const TemplateInput = z.object({
  name: Name,
  from: Hhmm,
  to: Hhmm,
  breakMinutes: z.int().min(0).max(240).default(60),
})
export const Template = TemplateInput.extend({ id: Id })
export type Template = z.infer<typeof Template>

export const Need = z.object({
  /** 0 is Sunday. */
  weekday: z.int().min(0).max(6),
  from: z.int().min(0).max(23),
  to: z.int().min(1).max(30),
  job: Job,
  count: z.int().min(1).max(50),
})
export type Need = z.infer<typeof Need>

/** What carrying a swap out would change. */
export const SwapCheck = z.object({
  warnings: z.array(RotaWarning),
  /** Some warning is more than overtime, so approving needs the manager to say so. */
  needsAccept: z.boolean(),
  overtimeMinutes: z.int(),
  /** The shortest rest between this shift and the taker's other shifts around it. */
  restMinutes: z.int().nullable(),
  /** Only for people who may see labour cost. */
  costChangeFils: z.int().nullable(),
})
export type SwapCheck = z.infer<typeof SwapCheck>

export const Swap = z.object({
  id: Id,
  shiftId: Id,
  day: IsoDate,
  from: Hhmm,
  to: Hhmm,
  fromStaff: Person,
  /** Empty: anyone may take it. */
  toStaff: Person.nullable(),
  status: z.enum(['requested', 'accepted', 'approved', 'rejected', 'cancelled']),
  /** Present while the swap is open and it is known who would take the shift. */
  check: SwapCheck.optional(),
})
export type Swap = z.infer<typeof Swap>

export const RotaWeek = z.object({
  weekStart: IsoDate,
  days: z.array(
    z.object({
      date: IsoDate,
      holiday: z.object({ name: z.string(), nameAr: z.string() }).nullable(),
      ramadan: z.boolean(),
      /** Only for people who may see labour cost. */
      plannedCostFils: z.int().nullable(),
      expectedSalesFils: z.int().nullable(),
      /** Part of the day is planned with nobody certified to be in charge. */
      noPersonInCharge: z.boolean(),
      /** Dubai: the certified person has left, and these are the days to name and certify another by. */
      inChargeGrace: z.object({ replaceBy: IsoDate, certifyBy: IsoDate }).nullable(),
      /** Hours where fewer are planned than needed. */
      short: z.array(z.object({ hour: z.int(), job: Job, missing: z.int() })),
    }),
  ),
  staff: z.array(Person.extend({ restDay: z.int(), weeklyHours: z.int() })),
  shifts: z.array(Shift),
  leave: z.array(z.object({ staffId: Id, day: IsoDate, kind: LeaveKind })),
  warnings: z.array(RotaWarning),
  templates: z.array(Template),
  needs: z.array(Need),
  swaps: z.array(Swap),
  labourTargetBp: z.int(),
  unpublished: z.int(),
})
export type RotaWeek = z.infer<typeof RotaWeek>

/* ---------- Attendance ---------- */

export const PunchKind = z.enum(['in', 'break_start', 'break_end', 'out'])
export type PunchKind = z.infer<typeof PunchKind>

export const ClockState = z.object({
  /** A clock-in at another branch may not have reached this server yet, so finishing here is offered. */
  elsewhere: z.boolean(),
  /** Null when the person signing in has no staff file. */
  staff: Person.nullable(),
  status: z.enum(['out', 'in', 'break']),
  since: IsoDateTime.nullable(),
  workedMinutes: z.int(),
  breakMinutes: z.int(),
  /** This screen may record time: a connected device, or a phone where the branch allows it. */
  canClock: z.enum(['device', 'phone', 'no']),
  todayShift: z.object({ from: Hhmm, to: Hhmm }).nullable(),
})
export type ClockState = z.infer<typeof ClockState>

export const Punch = z.object({
  id: Id,
  kind: PunchKind,
  at: IsoDateTime,
  source: z.enum(['device', 'phone', 'correction']),
  /** Replaced by a correction. Kept for the record. */
  replaced: z.boolean(),
})

/** What the law says about the hours actually clocked. */
export const ATTENDANCE_ISSUES = [
  'break_missed',
  'overtime_limit',
  'over_3_weeks',
  'juvenile_hours',
  'juvenile_night',
  'juvenile_overtime',
  'juvenile_day',
] as const
export const AttendanceIssue = z.enum(ATTENDANCE_ISSUES)
export type AttendanceIssue = z.infer<typeof AttendanceIssue>

export const AttendanceRow = z.object({
  staffId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  day: IsoDate,
  planned: z.object({ from: Hhmm, to: Hhmm }).nullable(),
  punches: z.array(Punch),
  workedMinutes: z.int(),
  breakMinutes: z.int(),
  lateMinutes: z.int(),
  issues: z.array(AttendanceIssue).optional(),
  status: z.enum(['ok', 'working', 'late', 'missing_punch', 'absent', 'leave', 'expected']),
})
export type AttendanceRow = z.infer<typeof AttendanceRow>

export const CorrectionInput = z.object({
  day: IsoDate,
  /** The day as it really was. Times before the start of the shift count as after midnight. */
  from: Hhmm,
  to: Hhmm,
  breakMinutes: z.int().min(0).max(240).default(0),
  reason: z.string().trim().min(3).max(300),
})
export type CorrectionInput = z.infer<typeof CorrectionInput>

export const Correction = CorrectionInput.extend({
  id: Id,
  staffId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  status: z.enum(['requested', 'approved', 'rejected']),
})
export type Correction = z.infer<typeof Correction>

export const AttendanceSettings = z.object({
  phoneAllowed: z.boolean().default(false),
  latitude: z.number().min(-90).max(90).nullable().default(null),
  longitude: z.number().min(-180).max(180).nullable().default(null),
  radiusMetres: z.int().min(30).max(2000).default(150),
  lateAfterMinutes: z.int().min(0).max(120).default(10),
})
export type AttendanceSettings = z.infer<typeof AttendanceSettings>

/* ---------- Leave ---------- */

export const LeaveInput = z
  .object({
    kind: LeaveKind,
    from: IsoDate,
    to: IsoDate,
    note: OptionalText,
    fileId: Id.nullish(),
    /** Which of the company's own kinds, when the kind is "other". */
    typeId: Id.nullish(),
  })
  .refine((l) => l.kind !== 'other' || !!l.typeId, { path: ['typeId'], message: 'required' })
  .refine((l) => l.to >= l.from, { path: ['to'], message: 'after_from' })
export type LeaveInput = z.infer<typeof LeaveInput>

export const LeaveRequest = z.object({
  id: Id,
  staffId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  kind: LeaveKind,
  from: IsoDate,
  to: IsoDate,
  days: z.int(),
  note: z.string().nullable(),
  fileId: Id.nullable(),
  /** The name of the company's own kind, when the kind is "other". */
  typeName: z.string().nullable().default(null),
  typeNameAr: z.string().nullable().default(null),
  status: z.enum(['requested', 'approved', 'rejected', 'cancelled']),
})
export type LeaveRequest = z.infer<typeof LeaveRequest>

export const LeaveBalance = z.object({
  staffId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  /** Annual leave in thousandths of a day. */
  annualMilli: z.int(),
  sickFullUsed: z.int(),
  sickHalfUsed: z.int(),
  sickUnpaidUsed: z.int(),
})
export type LeaveBalance = z.infer<typeof LeaveBalance>

export const HolidayDay = z.object({
  date: IsoDate,
  name: Name,
  nameAr: Name,
  estimated: z.boolean().default(false),
})
export type HolidayDay = z.infer<typeof HolidayDay>
export const HolidayYearView = z.object({
  year: z.int(),
  days: z.array(HolidayDay),
  ramadanFrom: IsoDate.nullable(),
  ramadanTo: IsoDate.nullable(),
  confirmed: z.boolean(),
  source: z.string(),
})
export type HolidayYearView = z.infer<typeof HolidayYearView>
export const HolidayYearInput = z.object({
  days: z.array(HolidayDay).max(40),
  ramadanFrom: IsoDate.nullable(),
  ramadanTo: IsoDate.nullable(),
})
const YearParams = z.object({ year: z.coerce.number().int().min(2020).max(2100) })

/* ---------- Payroll ---------- */

export const ITEM_KINDS = [
  'basic',
  'housing',
  'transport',
  'other_allowance',
  'unpaid_days',
  'sick_half',
  'overtime',
  'night_overtime',
  'rest_day',
  'holiday',
  'service_charge',
  'tips',
  'commission',
  'bonus',
  'other_earning',
  'correction',
  'leave_payout',
  'gratuity',
  'advance',
  'penalty',
  'damage',
  'meals',
  'uniform',
  'other_deduction',
  'pension',
] as const
export const ItemKind = z.enum(ITEM_KINDS)
export type ItemKind = z.infer<typeof ItemKind>

export const PayItem = z.object({
  kind: ItemKind,
  /** Earnings are positive, unpaid time is negative earnings, deductions are positive amounts taken off. */
  amountFils: z.int(),
  /** Days or minutes behind the amount. */
  days: z.int().optional(),
  minutes: z.int().optional(),
  note: z.string().optional(),
})
export type PayItem = z.infer<typeof PayItem>

export const PayWarning = z.object({
  staffId: Id.nullable(),
  code: z.enum([
    'no_pay',
    'absent_days',
    'missing_punch',
    'deduction_limited',
    'emirati_minimum',
    'pension_not_set',
    'pool_not_shared',
    'negative_net',
    'late_hours',
    'rider_tips_apart',
  ]),
  days: z.int().optional(),
  /** For late_hours: the approved month, and the minutes that reached us after it. */
  month: Month.optional(),
  minutes: z.int().optional(),
})
export type PayWarning = z.infer<typeof PayWarning>

/** How far a month's wages are from the share that has to be moved, and what follows if they are not. */
export const WageStanding = z.object({
  totalFils: z.int(),
  transferredFils: z.int(),
  shareBp: z.int(),
  onTimeShareBp: z.int(),
  requiredBp: z.int(),
  compliant: z.boolean(),
  daysLate: z.int(),
  stage: z
    .object({
      day: z.int(),
      code: z.enum(['alerts', 'permits', 'fine', 'dispute', 'attachment']),
      /** The published sources disagree about this day. */
      uncertain: z.boolean(),
    })
    .nullable(),
  short: z.array(z.object({ staffId: Id, shortFils: z.int() })),
})
export type WageStanding = z.infer<typeof WageStanding>

export const WageTransfersInput = z.object({
  paidOn: IsoDate,
  lines: z
    .array(z.object({ staffId: Id, amountFils: PositiveFils }))
    .min(1)
    .max(2000),
})
export type WageTransfersInput = z.infer<typeof WageTransfersInput>

export const PayLine = z.object({
  staffId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  earnings: z.array(PayItem),
  deductions: z.array(PayItem),
  grossFils: z.int(),
  deductionsFils: z.int(),
  netFils: z.int(),
})
export type PayLine = z.infer<typeof PayLine>

export const PayChange = z.object({
  staffId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  kind: z.union([ItemKind, z.enum(['joined', 'left'])]),
  beforeFils: z.int(),
  nowFils: z.int(),
})
export type PayChange = z.infer<typeof PayChange>

export const PayrollSummary = z.object({
  id: Id,
  month: Month,
  status: z.enum(['draft', 'approved', 'paid']),
  dueOn: IsoDate,
  paidOn: IsoDate.nullable(),
  staffCount: z.int(),
  grossFils: z.int(),
  deductionsFils: z.int(),
  netFils: z.int(),
})
export type PayrollSummary = z.infer<typeof PayrollSummary>

export const Payroll = PayrollSummary.extend({
  gratuityFils: z.int(),
  employerPensionFils: z.int(),
  lines: z.array(PayLine),
  changes: z.array(PayChange),
  warnings: z.array(PayWarning),
  /** Once approved: what the bank has moved. */
  wages: WageStanding.nullable(),
})
export type Payroll = z.infer<typeof Payroll>

export const Payslip = PayLine.extend({
  payrollId: Id,
  month: Month,
  companyName: z.string(),
  job: Job,
  paidOn: IsoDate.nullable(),
})
export type Payslip = z.infer<typeof Payslip>

export const ADJUSTMENT_KINDS = [
  'bonus',
  'commission',
  'other_earning',
  'penalty',
  'damage',
  'meals',
  'uniform',
  'other_deduction',
] as const
export const AdjustmentInput = z.object({
  staffId: Id,
  month: Month,
  kind: z.enum(ADJUSTMENT_KINDS),
  amountFils: z.int().min(1).max(100_000_000),
  note: z.string().trim().min(1).max(200),
})
export type AdjustmentInput = z.infer<typeof AdjustmentInput>
export const Adjustment = AdjustmentInput.extend({ id: Id, name: z.string(), nameAr: z.string().nullable() })
export type Adjustment = z.infer<typeof Adjustment>

export const AdvanceInput = z.object({
  staffId: Id,
  amountFils: z.int().min(100).max(100_000_000),
  paidOn: IsoDate,
  months: z.int().min(1).max(36),
})
export type AdvanceInput = z.infer<typeof AdvanceInput>
export const Advance = AdvanceInput.extend({
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  leftFils: z.int(),
})
export type Advance = z.infer<typeof Advance>

/** A kind of leave the company gives beyond those of the law (Decree-Law 23/2026 may add more). */
export const LeaveType = z.object({
  id: Id,
  name: Name,
  nameAr: z.string().trim().max(120).nullable().default(null),
  /** Most days in a calendar year. Empty: no limit. */
  daysPerYear: z.int().min(1).max(366).nullable().default(null),
  paid: z.enum(['full', 'half', 'unpaid']).default('full'),
})
export type LeaveType = z.infer<typeof LeaveType>

export const PayrollSettings = z.object({
  /** Share of the service charge handed to staff. */
  serviceChargeShareBp: z.int().min(0).max(10_000).default(0),
  /** Card tips paid out with wages. Leave off when tips are handed out on the day. */
  tipsThroughPayroll: z.boolean().default(false),
  shareBy: z.enum(['equal', 'hours', 'points']).default('hours'),
  restDayRule: z.enum(['pay', 'day_off']).default('pay'),
  holidayRule: z.enum(['pay', 'day_off']).default('pay'),
  /** Extra time shorter than this is not counted. */
  overtimeAfterMinutes: z.int().min(0).max(60).default(15),
  labourTargetBp: z.int().min(0).max(10_000).default(3_000),
  /** National pension rates. Empty until the company confirms them with the pension authority. */
  pensionUaeEmployeeBp: z.int().min(0).max(3_000).nullable().default(null),
  pensionUaeEmployerBp: z.int().min(0).max(3_000).nullable().default(null),
  pensionGccEmployeeBp: z.int().min(0).max(3_000).nullable().default(null),
  pensionGccEmployerBp: z.int().min(0).max(3_000).nullable().default(null),
  /**
   * Whether the venue's activity is among the sectors that owe Emiratis between 20 and 49 staff. The annex of
   * Ministerial Resolution 455/2023 has not been checked for restaurants, so the company says.
   */
  emiratiSector: z.enum(['ask', 'listed', 'not_listed']).default('ask'),
  /** Wage file: 13 digit establishment number and the 9 digit routing code of the paying bank. */
  employerId: z
    .string()
    .regex(/^\d{13}$/, 'thirteen_digits')
    .nullable()
    .default(null),
  employerRoutingCode: z
    .string()
    .regex(/^\d{9}$/, 'nine_digits')
    .nullable()
    .default(null),
  employerReference: z.string().trim().max(35).nullable().default(null),
  /*
   * How the paying agent wants the wage file. No official specification was seen and the published layouts
   * disagree (docs/research/02, 1.5), so each is the company's to set from its agent's guide.
   */
  wpsVariableRecords: z.boolean().default(false),
  wpsSeparator: z.enum([',', '|']).default(','),
  wpsControlFirst: z.boolean().default(false),
  wpsAmounts: z.enum(['aed', 'fils']).default('aed'),
  leaveTypes: z.array(LeaveType).max(20).default([]),
})
export type PayrollSettings = z.infer<typeof PayrollSettings>

export const WageFile = z.object({
  fileName: z.string().nullable(),
  content: z.string().nullable(),
  problems: z.array(
    z.object({
      staffId: Id.nullable(),
      name: z.string().nullable(),
      code: z.enum([
        'employer_id',
        'employer_bank',
        'person_id',
        'bank_code',
        'account',
        'iban_check',
        'empty',
      ]),
    }),
  ),
})
export type WageFile = z.infer<typeof WageFile>

export const SettlementReason = z.enum(['resigned', 'terminated', 'contract_end'])
export const Settlement = z.object({
  staffId: Id,
  lastDay: IsoDate,
  serviceDays: z.int(),
  unpaidDays: z.int(),
  basicFils: z.int(),
  gratuityFils: z.int(),
  /** Annual leave not taken, in thousandths of a day, and what it is worth. */
  leaveMilli: z.int(),
  leaveFils: z.int(),
  advanceFils: z.int(),
  payBy: IsoDate,
})
export type Settlement = z.infer<typeof Settlement>

/* ---------- Performance, overview, checklists ---------- */

export const Performance = z.object({
  staff: z.array(
    z.object({
      staffId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      job: Job,
      workedMinutes: z.int(),
      salesFils: z.int(),
      invoices: z.int(),
      perHourFils: z.int(),
    }),
  ),
  days: z.array(
    z.object({
      date: IsoDate,
      salesFils: z.int(),
      labourFils: z.int().nullable(),
      labourBp: z.int().nullable(),
    }),
  ),
  labourTargetBp: z.int(),
})
export type Performance = z.infer<typeof Performance>

export const Establishment = z.object({
  /** The legal entity: one trade licence is one establishment with the ministry. */
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  headcount: z.int(),
  emiratis: z.int(),
  rule: z.enum(['none', 'small', 'large']),
  needed: z.int().nullable(),
  /** Of those needed, how many are not there. */
  shortfall: z.int(),
  /** What the shortfall costs, as last published. Large: each month. Small: for the year named. */
  fineFils: z.int(),
  finePer: z.enum(['month', 'year']),
  /** The year the amount or the target was published for, when it is not this one. */
  publishedFor: z.int().nullable(),
})
export type Establishment = z.infer<typeof Establishment>

export const SubstituteDay = z.object({
  staffId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  workedOn: IsoDate,
  reason: z.enum(['rest_day', 'holiday']),
  givenOn: IsoDate.nullable(),
})
export type SubstituteDay = z.infer<typeof SubstituteDay>
export const SubstituteDayInput = z.object({ staffId: Id, workedOn: IsoDate, givenOn: IsoDate })
export type SubstituteDayInput = z.infer<typeof SubstituteDayInput>

export const TeamOverview = z.object({
  /** Emiratisation is judged for each establishment by itself. */
  establishments: z.array(Establishment).default([]),
  headcount: z.int(),
  emiratis: z.int(),
  /** Emiratis the law asks for now, or null below the size that applies. */
  emiratisNeeded: z.int().nullable(),
  emiratisRule: z.enum(['none', 'small', 'large']),
  /** 20 to 49 staff and the company has not said whether its sector is one of those listed. */
  emiratisAskSector: z.boolean(),
  expiring: z.array(
    z.object({
      staffId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      kind: DocumentKind,
      expiresOn: IsoDate,
      daysLeft: z.int(),
    }),
  ),
  leaveWaiting: z.int(),
  correctionsWaiting: z.int(),
})
export type TeamOverview = z.infer<typeof TeamOverview>

/** Everything the company holds about one member of staff, for that person. */
export const MyData = z.object({
  staff: Staff,
  pay: z.array(PayInput),
  bank: BankInput,
  documents: z.array(StaffDocument.extend({ number: z.string().nullable() })),
  attendance: z.array(z.object({ day: IsoDate, kind: PunchKind, at: IsoDateTime })),
  leave: z.array(LeaveRequest),
  payslips: z.array(Payslip),
  substituteDays: z.array(SubstituteDay),
  generatedAt: IsoDateTime,
})
export type MyData = z.infer<typeof MyData>

export const ChecklistInput = z.object({
  name: Name,
  nameAr: OptionalText,
  moment: z.enum(['opening', 'closing', 'daily']),
  /** Only people with this job see it. Empty: everyone. */
  job: Job.nullable().default(null),
  active: z.boolean().default(true),
  items: z
    .array(
      z.object({ id: Id, title: Name, titleAr: OptionalText, photoRequired: z.boolean().default(false) }),
    )
    .min(1)
    .max(60),
})
export type ChecklistInput = z.infer<typeof ChecklistInput>
export const Checklist = ChecklistInput.extend({ id: Id, branchId: Id })
export type Checklist = z.infer<typeof Checklist>

export const TaskList = z.object({
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  moment: z.enum(['opening', 'closing', 'daily']),
  job: Job.nullable(),
  items: z.array(
    z.object({
      id: Id,
      title: z.string(),
      titleAr: z.string().nullable(),
      photoRequired: z.boolean(),
      done: z.object({ by: z.string(), at: IsoDateTime, photoFileId: Id.nullable() }).nullable(),
    }),
  ),
})
export type TaskList = z.infer<typeof TaskList>

const Decide = z.object({ approve: z.boolean() })
const Range = z.object({ from: IsoDate, to: IsoDate })
const Week = z.object({ week: IsoDate })
const StaffId = z.object({ staffId: Id })

export const MyTips = z.object({
  month: z.string(),
  shareBy: z.enum(['equal', 'hours', 'points']),
  /** The part of the service charge that goes to the staff, in basis points. */
  serviceShareBp: z.int(),
  /** False: tips are handed out on the day and are not split here. */
  tipsInPayroll: z.boolean(),
  branches: z.array(
    z.object({
      branchId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      tipsFils: z.int(),
      serviceChargeFils: z.int(),
      serviceShareFils: z.int(),
      /** How many share, and the hours of all of them together. */
      people: z.int(),
      totalMinutes: z.int(),
      myMinutes: z.int(),
      myPoints: z.int(),
      myTipsFils: z.int(),
      myServiceFils: z.int(),
    }),
  ),
})
export type MyTips = z.infer<typeof MyTips>

export const peopleApi = {
  ...announcementsApi,
  ...lessonsApi,
  ...notesApi,
  ...handoverApi,
  ...firstDayApi,
  ...costsApi,
  ...strainApi,
  ...pulseApi,
  ...helpApi,
  ...hiringApi,
  ...trainingApi,
  ...importApi,
  ...suggestApi,
  overview: endpoint({
    method: 'GET',
    path: '/people/overview',
    summary: 'What needs attention about the team',
    access: 'people.view_staff',
    response: TeamOverview,
  }),
  listStaff: endpoint({
    method: 'GET',
    path: '/people/staff',
    summary: 'Staff files',
    access: 'people.view_staff',
    response: z.array(Staff),
  }),
  listAccounts: endpoint({
    method: 'GET',
    path: '/people/accounts',
    summary: 'People who can sign in, to link to a staff file',
    access: 'people.manage_staff',
    response: z.array(
      z.object({ id: Id, name: z.string(), nameAr: z.string().nullable(), linked: z.boolean() }),
    ),
  }),
  getStaff: endpoint({
    method: 'GET',
    path: '/people/staff/:id',
    summary: 'One staff file',
    access: 'people.view_staff',
    params: IdParams,
    response: StaffDetail,
  }),
  saveStaff: endpoint({
    method: 'PUT',
    path: '/people/staff/:id',
    summary: 'Add or change a staff file',
    access: 'people.manage_staff',
    only: 'cloud',
    params: IdParams,
    body: StaffInput,
    response: StaffDetail,
  }),
  openSensitive: endpoint({
    method: 'POST',
    path: '/people/staff/:id/sensitive',
    summary: 'Show pay, bank details and document numbers. Each opening is logged',
    access: 'people.view_pay',
    only: 'cloud',
    secret: true,
    params: IdParams,
    response: Sensitive,
  }),
  addPay: endpoint({
    method: 'POST',
    path: '/people/staff/:id/pay',
    summary: 'Set pay from a date',
    access: 'people.manage_pay',
    only: 'cloud',
    params: IdParams,
    body: PayInput,
    response: Ok,
  }),
  saveBank: endpoint({
    method: 'PUT',
    path: '/people/staff/:id/bank',
    summary: 'Set where wages are paid',
    access: 'people.manage_pay',
    only: 'cloud',
    params: IdParams,
    body: BankInput,
    response: Ok,
  }),
  saveDocument: endpoint({
    method: 'PUT',
    path: '/people/documents/:id',
    summary: 'Add or renew a document',
    access: 'people.manage_staff',
    only: 'cloud',
    params: IdParams,
    body: DocumentInput,
    response: Ok,
  }),
  removeDocument: endpoint({
    method: 'DELETE',
    path: '/people/documents/:id',
    summary: 'Remove a document',
    access: 'people.manage_staff',
    only: 'cloud',
    params: IdParams,
    response: Ok,
  }),
  settlement: endpoint({
    method: 'GET',
    path: '/people/staff/:id/settlement',
    summary: 'What is owed if this person leaves on a day',
    access: 'people.view_pay',
    only: 'cloud',
    params: IdParams,
    query: z.object({ lastDay: IsoDate }),
    response: Settlement,
  }),
  endEmployment: endpoint({
    method: 'POST',
    path: '/people/staff/:id/leave-company',
    summary: 'Record that someone leaves. The settlement is paid with that month',
    access: 'people.manage_pay',
    only: 'cloud',
    params: IdParams,
    body: z.object({ lastDay: IsoDate, reason: SettlementReason }),
    response: Settlement,
  }),

  rotaWeek: endpoint({
    method: 'GET',
    path: '/people/rota',
    summary: 'One week of the rota',
    access: 'people.plan_rota',
    scope: 'branch',
    query: Week,
    response: RotaWeek,
  }),
  saveShift: endpoint({
    method: 'PUT',
    path: '/people/shifts/:id',
    summary: 'Plan or change a shift',
    access: 'people.plan_rota',
    scope: 'branch',
    params: IdParams,
    body: ShiftInput,
    response: Ok,
  }),
  removeShift: endpoint({
    method: 'DELETE',
    path: '/people/shifts/:id',
    summary: 'Remove a shift',
    access: 'people.plan_rota',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
  copyWeek: endpoint({
    method: 'POST',
    path: '/people/rota/copy',
    summary: 'Fill an empty week from another one',
    access: 'people.plan_rota',
    scope: 'branch',
    body: z.object({ fromWeek: IsoDate, toWeek: IsoDate }),
    response: z.object({ added: z.int() }),
  }),
  publishWeek: endpoint({
    method: 'POST',
    path: '/people/rota/publish',
    summary: 'Show the week to staff and tell them',
    access: 'people.plan_rota',
    scope: 'branch',
    body: Week,
    response: z.object({ published: z.int() }),
  }),
  saveTemplate: endpoint({
    method: 'PUT',
    path: '/people/templates/:id',
    summary: 'Add or change a shift template',
    access: 'people.plan_rota',
    scope: 'branch',
    params: IdParams,
    body: TemplateInput,
    response: Ok,
  }),
  removeTemplate: endpoint({
    method: 'DELETE',
    path: '/people/templates/:id',
    summary: 'Remove a shift template',
    access: 'people.plan_rota',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
  saveNeeds: endpoint({
    method: 'PUT',
    path: '/people/needs',
    summary: 'How many people each hour needs',
    access: 'people.plan_rota',
    scope: 'branch',
    body: z.object({ needs: z.array(Need).max(200) }),
    response: Ok,
  }),
  decideSwap: endpoint({
    method: 'POST',
    path: '/people/swaps/:id/decide',
    summary: 'Approve or refuse a shift swap',
    access: 'people.plan_rota',
    scope: 'branch',
    params: IdParams,
    /** acceptWarnings: the manager has read what the swap breaks and approves it all the same. */
    body: Decide.extend({ acceptWarnings: z.boolean().optional() }),
    response: Ok,
  }),

  myPapers: endpoint({
    method: 'GET',
    path: '/people/me/papers',
    summary: 'My documents that run out within two months, or already have',
    access: 'people.self',
    response: z.array(z.object({ id: Id, kind: DocumentKind, expiresOn: IsoDate, daysLeft: z.int() })),
  }),
  myRota: endpoint({
    method: 'GET',
    path: '/people/me/rota',
    summary: 'My coming shifts',
    access: 'people.self',
    response: z.object({
      staff: Person.nullable(),
      shifts: z.array(Shift.extend({ branchName: z.string(), branchNameAr: z.string().nullable() })),
      colleagues: z.array(Person),
      /** Swaps I asked for, and swaps I can take. */
      mine: z.array(Swap),
      offered: z.array(Swap),
    }),
  }),
  requestSwap: endpoint({
    method: 'POST',
    path: '/people/me/swaps',
    summary: 'Ask to give a shift away',
    access: 'people.self',
    body: z.object({ shiftId: Id, toStaffId: Id.nullable() }),
    response: Ok,
  }),
  answerSwap: endpoint({
    method: 'POST',
    path: '/people/me/swaps/:id',
    summary: 'Take a colleague’s shift, or cancel my own request',
    access: 'people.self',
    params: IdParams,
    body: z.object({ answer: z.enum(['accept', 'cancel']) }),
    response: Ok,
  }),

  clockState: endpoint({
    method: 'GET',
    path: '/people/me/clock',
    summary: 'Whether I am clocked in',
    access: 'people.self',
    scope: 'branch',
    response: ClockState,
  }),
  clock: endpoint({
    method: 'POST',
    path: '/people/me/clock',
    summary: 'Clock in, take a break or clock out',
    access: 'people.self',
    scope: 'branch',
    body: z.object({
      kind: PunchKind,
      location: z.object({ latitude: z.number(), longitude: z.number() }).nullish(),
    }),
    response: ClockState,
  }),
  myHours: endpoint({
    method: 'GET',
    path: '/people/me/hours',
    summary: 'My hours in a month',
    access: 'people.self',
    query: z.object({ month: Month }),
    response: z.object({ rows: z.array(AttendanceRow), corrections: z.array(Correction) }),
  }),
  requestCorrection: endpoint({
    method: 'POST',
    path: '/people/me/corrections',
    summary: 'Say what my hours really were',
    access: 'people.self',
    body: CorrectionInput,
    response: Ok,
  }),

  attendance: endpoint({
    method: 'GET',
    path: '/people/attendance',
    summary: 'Who came, when and for how long',
    access: 'people.manage_attendance',
    scope: 'branch',
    query: Range,
    response: z.object({ rows: z.array(AttendanceRow), corrections: z.array(Correction) }),
  }),
  correctAttendance: endpoint({
    method: 'POST',
    path: '/people/attendance/corrections',
    summary: 'Correct someone’s hours, with a reason',
    access: 'people.manage_attendance',
    scope: 'branch',
    body: CorrectionInput.extend({ staffId: Id }),
    response: Ok,
  }),
  decideCorrection: endpoint({
    method: 'POST',
    path: '/people/attendance/corrections/:id/decide',
    summary: 'Approve or refuse a correction',
    access: 'people.manage_attendance',
    scope: 'branch',
    params: IdParams,
    body: Decide,
    response: Ok,
  }),
  attendanceSettings: endpoint({
    method: 'GET',
    path: '/people/attendance/settings',
    summary: 'Clocking rules of this branch',
    access: 'people.manage_attendance',
    scope: 'branch',
    response: AttendanceSettings,
  }),
  saveAttendanceSettings: endpoint({
    method: 'PUT',
    path: '/people/attendance/settings',
    summary: 'Change the clocking rules of this branch',
    access: 'people.manage_attendance',
    scope: 'branch',
    body: AttendanceSettings,
    response: AttendanceSettings,
  }),

  myLeave: endpoint({
    method: 'GET',
    path: '/people/me/leave',
    summary: 'My leave',
    access: 'people.self',
    response: z.object({
      balance: LeaveBalance.nullable(),
      requests: z.array(LeaveRequest),
      holidays: z.array(HolidayDay),
      types: z.array(LeaveType),
    }),
  }),
  requestLeave: endpoint({
    method: 'POST',
    path: '/people/me/leave',
    summary: 'Ask for leave',
    access: 'people.self',
    body: LeaveInput,
    response: Ok,
  }),
  cancelMyLeave: endpoint({
    method: 'POST',
    path: '/people/me/leave/:id/cancel',
    summary: 'Withdraw a leave request',
    access: 'people.self',
    params: IdParams,
    response: Ok,
  }),
  substituteDays: endpoint({
    method: 'GET',
    path: '/people/substitute-days',
    summary: 'Days off owed for rest days and holidays worked',
    access: 'people.approve_leave',
    response: z.array(SubstituteDay),
  }),
  giveSubstituteDay: endpoint({
    method: 'POST',
    path: '/people/substitute-days',
    summary: 'Record the day off given for a rest day or holiday worked',
    access: 'people.approve_leave',
    body: SubstituteDayInput,
    response: Ok,
  }),
  myData: endpoint({
    method: 'GET',
    path: '/people/me/data',
    summary: 'A copy of everything held about me',
    access: 'people.self',
    response: MyData,
  }),
  listLeave: endpoint({
    method: 'GET',
    path: '/people/leave',
    summary: 'Leave requests and balances',
    access: 'people.approve_leave',
    response: z.object({
      requests: z.array(LeaveRequest),
      balances: z.array(LeaveBalance),
      types: z.array(LeaveType),
    }),
  }),
  addLeave: endpoint({
    method: 'POST',
    path: '/people/leave',
    summary: 'Record approved leave for someone',
    access: 'people.approve_leave',
    body: LeaveInput.safeExtend(StaffId.shape),
    response: Ok,
  }),
  decideLeave: endpoint({
    method: 'POST',
    path: '/people/leave/:id/decide',
    summary: 'Approve or refuse leave',
    access: 'people.approve_leave',
    params: IdParams,
    body: Decide,
    response: Ok,
  }),
  adjustLeave: endpoint({
    method: 'POST',
    path: '/people/leave/adjustments',
    summary: 'Add or take annual leave days, such as an opening balance',
    access: 'people.approve_leave',
    body: StaffId.extend({ daysMilli: z.int().min(-365_000).max(365_000), reason: Name }),
    response: Ok,
  }),
  holidays: endpoint({
    method: 'GET',
    path: '/people/holidays/:year',
    summary: 'Public holidays and Ramadan of a year',
    access: 'people.self',
    params: YearParams,
    response: HolidayYearView,
  }),
  saveHolidays: endpoint({
    method: 'PUT',
    path: '/people/holidays/:year',
    summary: 'Confirm or change the holidays of a year',
    access: 'people.manage_staff',
    only: 'cloud',
    params: YearParams,
    body: HolidayYearInput,
    response: HolidayYearView,
  }),

  listPayrolls: endpoint({
    method: 'GET',
    path: '/people/payrolls',
    summary: 'Payroll months',
    access: 'people.run_payroll',
    only: 'cloud',
    response: z.array(PayrollSummary),
  }),
  preparePayroll: endpoint({
    method: 'POST',
    path: '/people/payrolls',
    summary: 'Work out, or work out again, a month’s draft',
    access: 'people.run_payroll',
    only: 'cloud',
    body: z.object({ month: Month }),
    response: Payroll,
  }),
  getPayroll: endpoint({
    method: 'GET',
    path: '/people/payrolls/:id',
    summary: 'One payroll month',
    access: 'people.run_payroll',
    only: 'cloud',
    params: IdParams,
    response: Payroll,
  }),
  approvePayroll: endpoint({
    method: 'POST',
    path: '/people/payrolls/:id/approve',
    summary: 'Approve and lock a payroll',
    access: 'people.approve_payroll',
    only: 'cloud',
    params: IdParams,
    /** The total the person saw, so a draft worked out again in between is not approved unseen. */
    body: z.object({ netFils: z.int() }),
    response: Ok,
  }),
  recordTransfers: endpoint({
    method: 'POST',
    path: '/people/payrolls/:id/transfers',
    summary: 'Write down what the bank moved to each person',
    access: 'people.approve_payroll',
    only: 'cloud',
    params: IdParams,
    body: WageTransfersInput,
    response: Ok,
  }),
  markPaid: endpoint({
    method: 'POST',
    path: '/people/payrolls/:id/paid',
    summary: 'Record that wages were paid',
    access: 'people.approve_payroll',
    only: 'cloud',
    params: IdParams,
    body: z.object({ paidOn: IsoDate }),
    response: Ok,
  }),
  wageFile: endpoint({
    method: 'POST',
    path: '/people/payrolls/:id/wage-file',
    summary: 'Make the wage file for the bank',
    access: 'people.run_payroll',
    only: 'cloud',
    secret: true,
    params: IdParams,
    response: WageFile,
  }),
  listAdjustments: endpoint({
    method: 'GET',
    path: '/people/adjustments',
    summary: 'Bonuses and deductions of a month',
    access: 'people.run_payroll',
    only: 'cloud',
    query: z.object({ month: Month }),
    response: z.array(Adjustment),
  }),
  addAdjustment: endpoint({
    method: 'POST',
    path: '/people/adjustments',
    summary: 'Add a bonus or deduction',
    access: 'people.run_payroll',
    only: 'cloud',
    body: AdjustmentInput,
    response: Ok,
  }),
  removeAdjustment: endpoint({
    method: 'DELETE',
    path: '/people/adjustments/:id',
    summary: 'Remove a bonus or deduction',
    access: 'people.run_payroll',
    only: 'cloud',
    params: IdParams,
    response: Ok,
  }),
  listAdvances: endpoint({
    method: 'GET',
    path: '/people/advances',
    summary: 'Salary advances',
    access: 'people.view_pay',
    only: 'cloud',
    response: z.array(Advance),
  }),
  giveAdvance: endpoint({
    method: 'POST',
    path: '/people/advances',
    summary: 'Record a salary advance',
    access: 'people.manage_pay',
    only: 'cloud',
    body: AdvanceInput,
    response: Ok,
  }),
  payrollSettings: endpoint({
    method: 'GET',
    path: '/people/payroll-settings',
    summary: 'Payroll rules the company chooses',
    access: 'people.run_payroll',
    only: 'cloud',
    response: PayrollSettings,
  }),
  savePayrollSettings: endpoint({
    method: 'PUT',
    path: '/people/payroll-settings',
    summary: 'Change payroll rules',
    access: 'people.manage_pay',
    only: 'cloud',
    body: PayrollSettings,
    response: PayrollSettings,
  }),
  myTips: endpoint({
    method: 'GET',
    path: '/people/me/tips',
    summary: 'This month’s tips and service charge, and my part so far',
    access: 'people.self',
    only: 'cloud',
    response: MyTips,
  }),
  myPayslips: endpoint({
    method: 'GET',
    path: '/people/me/payslips',
    summary: 'My payslips',
    access: 'people.self',
    only: 'cloud',
    response: z.array(Payslip),
  }),
  payslip: endpoint({
    method: 'GET',
    path: '/people/payslips/:payrollId/:staffId',
    summary: 'One payslip: my own, or anyone’s for payroll',
    access: 'people.self',
    only: 'cloud',
    params: z.object({ payrollId: Id, staffId: Id }),
    response: Payslip,
  }),

  performance: endpoint({
    method: 'GET',
    path: '/people/performance',
    summary: 'Sales per person and hour, labour cost per day',
    access: 'people.view_labour_cost',
    scope: 'branch',
    query: Range,
    response: Performance,
  }),

  listChecklists: endpoint({
    method: 'GET',
    path: '/people/checklists',
    summary: 'Checklists of this branch',
    access: 'people.manage_tasks',
    scope: 'branch',
    response: z.array(Checklist),
  }),
  saveChecklist: endpoint({
    method: 'PUT',
    path: '/people/checklists/:id',
    summary: 'Add or change a checklist',
    access: 'people.manage_tasks',
    scope: 'branch',
    params: IdParams,
    body: ChecklistInput,
    response: Ok,
  }),
  tasks: endpoint({
    method: 'GET',
    path: '/people/tasks',
    summary: 'Today’s checklists',
    access: 'people.self',
    scope: 'branch',
    response: z.object({ day: IsoDate, lists: z.array(TaskList) }),
  }),
  tick: endpoint({
    method: 'POST',
    path: '/people/tasks/:id/tick',
    summary: 'Mark a task done today',
    access: 'people.self',
    scope: 'branch',
    params: IdParams,
    body: z.object({ photoFileId: Id.nullish() }),
    response: Ok,
  }),
  untick: endpoint({
    method: 'DELETE',
    path: '/people/tasks/:id/tick',
    summary: 'Take back a tick made by mistake',
    access: 'people.self',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
}
