import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDate, IsoDateTime, Ok } from '../shared/fields.ts'
import { ReceiptDocument } from '../tax/index.ts'
import { ADDON_CODES, PLAN_CODES, PLAN_FEATURES } from './features.ts'

/** What a company sees of its own account with the seller. */

export const PlanCodeSchema = z.enum(PLAN_CODES)
export const AddonCodeSchema = z.enum(ADDON_CODES)
export const BillingPeriod = z.enum(['month', 'year'])
export type BillingPeriod = z.infer<typeof BillingPeriod>

export const AccountLevelSchema = z.enum(['full', 'limited', 'paused', 'stopped'])
export const AccountReasonSchema = z.enum([
  'ok',
  'trial',
  'trial_ended',
  'payment_late',
  'paused',
  'suspended',
  'licence_old',
])
export const AccountWarning = z.object({
  code: z.enum([
    'trial_ends',
    'limited_soon',
    'selling_stops',
    'suspension',
    'pause_starts',
    'payment_due',
    'licence_old',
    'no_licence',
  ]),
  on: IsoDate,
})

export const NoticeKind = z.enum(['info', 'maintenance', 'incident'])
export const Notice = z.object({
  id: Id,
  kind: NoticeKind,
  titleEn: z.string(),
  titleAr: z.string(),
  bodyEn: z.string(),
  bodyAr: z.string(),
  startsAt: IsoDateTime,
  endsAt: IsoDateTime.nullable(),
  emergency: z.boolean(),
  resolvedAt: IsoDateTime.nullable(),
})
export type Notice = z.infer<typeof Notice>

export const NoticeInput = z.object({
  kind: NoticeKind,
  titleEn: z.string().trim().min(3).max(120),
  titleAr: z.string().trim().min(3).max(120),
  bodyEn: z.string().trim().min(3).max(1_000),
  bodyAr: z.string().trim().min(3).max(1_000),
  startsAt: IsoDateTime,
  endsAt: IsoDateTime.nullish(),
  emergency: z.boolean().default(false),
})
export type NoticeInput = z.infer<typeof NoticeInput>

export const AccountState = z.object({
  level: AccountLevelSchema,
  reason: AccountReasonSchema,
  warnings: z.array(AccountWarning),
  /** What the plan includes. Screens hide the rest. */
  features: z.array(z.enum(PLAN_FEATURES)),
  /** Messages of the seller that apply now or are coming. */
  notices: z.array(Notice),
  /** The seller's support is the one looking, and can change nothing. */
  support: z.boolean(),
})
export type AccountState = z.infer<typeof AccountState>

export const PlanPrice = z.object({
  code: z.string(),
  kind: z.enum(['plan', 'addon']),
  monthlyFils: z.int(),
  yearlyFils: z.int(),
})
export type PlanPrice = z.infer<typeof PlanPrice>

export const Charge = z.object({
  id: Id,
  periodStart: IsoDate,
  periodEnd: IsoDate,
  issuedOn: IsoDate,
  dueOn: IsoDate,
  netFils: z.int(),
  vatFils: z.int(),
  totalFils: z.int(),
  invoiceNumber: z.string(),
  paidOn: IsoDate.nullable(),
  cancelled: z.boolean(),
})
export type Charge = z.infer<typeof Charge>

export const Subscription = z.object({
  /** null: this installation does not charge this company. */
  status: z.enum(['trial', 'active']).nullable(),
  plan: PlanCodeSchema.nullable(),
  addons: z.array(AddonCodeSchema),
  period: BillingPeriod,
  price: z.array(z.object({ code: z.string(), fils: z.int() })),
  trialEndsOn: IsoDate.nullable(),
  pausedFrom: IsoDate.nullable(),
  pausedUntil: IsoDate.nullable(),
  suspendFrom: IsoDate.nullable(),
  /** Days of pause left within a year. */
  pauseDaysLeft: z.int(),
  pausePercent: z.int(),
  charges: z.array(Charge),
  plans: z.array(PlanPrice),
  support: z.object({
    /** The reseller's name, when the company buys from one. */
    name: z.string().nullable(),
    phone: z.string().nullable(),
    email: z.string().nullable(),
    hours: z.string().nullable(),
    urgentHours: z.int().nullable(),
    normalHours: z.int().nullable(),
  }),
})
export type Subscription = z.infer<typeof Subscription>

export const ChoosePlanInput = z.object({
  plan: PlanCodeSchema,
  addons: z.array(AddonCodeSchema).default([]),
  period: BillingPeriod.default('month'),
})
export type ChoosePlanInput = z.infer<typeof ChoosePlanInput>

export const PauseInput = z.object({ from: IsoDate, until: IsoDate })

export const SupportGrant = z.object({
  id: Id,
  grantedByName: z.string(),
  reason: z.string().nullable(),
  startsAt: IsoDateTime,
  expiresAt: IsoDateTime,
  endedAt: IsoDateTime.nullable(),
  active: z.boolean(),
})
export type SupportGrant = z.infer<typeof SupportGrant>

export const SupportAccess = z.object({
  grants: z.array(SupportGrant),
  views: z.array(z.object({ id: Id, at: IsoDateTime, staffName: z.string(), path: z.string() })),
})
export type SupportAccess = z.infer<typeof SupportAccess>

export const SUPPORT_HOURS = [1, 8, 24, 72] as const
export const SupportGrantInput = z.object({
  hours: z.union([z.literal(1), z.literal(8), z.literal(24), z.literal(72)]),
  reason: z.string().trim().max(300).nullish(),
})
export type SupportGrantInput = z.infer<typeof SupportGrantInput>

const own = { access: 'operator.manage_subscription', only: 'cloud' } as const
const help = { access: 'operator.grant_support', only: 'cloud' } as const

export const supportAccessApi = {
  supportAccess: endpoint({
    method: 'GET',
    path: '/operator/support-access',
    summary: 'When support could look, and what it looked at',
    ...help,
    response: SupportAccess,
  }),
  allowSupport: endpoint({
    method: 'POST',
    path: '/operator/support-access',
    summary: 'Let support look for a while',
    ...help,
    wholeCompany: true,
    body: SupportGrantInput,
    response: SupportGrant,
  }),
  endSupport: endpoint({
    method: 'DELETE',
    path: '/operator/support-access/:id',
    summary: 'End support access at once',
    ...help,
    wholeCompany: true,
    params: IdParams,
    response: Ok,
  }),
}

/** A licence as a file: what a server without a connection to the cloud goes by. */
export const LicenceFile = z.object({
  body: z.string().max(5_000),
  signature: z.string().max(200),
  publicKey: z.string().max(200),
})
export type LicenceFile = z.infer<typeof LicenceFile>

export const LicenceState = z.object({
  /** What the seller needs to know to write a licence for a server on its own. */
  installationId: Id,
  onOwnServer: z.boolean(),
  /** The last day the licence is good for without hearing from the seller. */
  validUntil: IsoDate.nullable(),
})
export type LicenceState = z.infer<typeof LicenceState>

export const licenceApi = {
  licence: endpoint({
    method: 'GET',
    path: '/operator/licence',
    summary: 'The licence of this server',
    access: 'operator.manage_subscription',
    scope: 'branch',
    response: LicenceState,
  }),
  importLicence: endpoint({
    method: 'POST',
    path: '/operator/licence',
    summary: 'Load a licence file',
    access: 'operator.manage_subscription',
    scope: 'branch',
    body: LicenceFile,
    response: Ok,
  }),
}

export const AccountClosure = z.object({
  closeOn: IsoDate.nullable(),
  requestedByName: z.string().nullable(),
  /** The earliest day that can be chosen now. */
  earliest: IsoDate,
  /** How long what the law wants is kept after leaving. */
  keptYears: z.int(),
  /** Why nothing may be erased for now, such as a dispute or an audit. Null: no hold. */
  legalHold: z.string().nullable(),
})
export type AccountClosure = z.infer<typeof AccountClosure>

export const CloseAccountInput = z.object({ closeOn: IsoDate, reason: z.string().trim().max(500).nullish() })

export const leavingApi = {
  closure: endpoint({
    method: 'GET',
    path: '/operator/leaving',
    summary: 'Whether the account is about to close',
    ...own,
    response: AccountClosure,
  }),
  leave: endpoint({
    method: 'POST',
    path: '/operator/leaving',
    summary: 'Close the account on a day',
    ...own,
    wholeCompany: true,
    body: CloseAccountInput,
    response: Ok,
  }),
  holdRecords: endpoint({
    method: 'PUT',
    path: '/operator/legal-hold',
    summary: 'Keep everything while a dispute or an audit runs, or end that',
    ...own,
    wholeCompany: true,
    body: z.object({ reason: z.string().trim().min(3).max(500).nullable() }),
    response: Ok,
  }),
  stay: endpoint({
    method: 'DELETE',
    path: '/operator/leaving',
    summary: 'Keep the account after all',
    ...own,
    wholeCompany: true,
    response: Ok,
  }),
}

export const statusApi = {
  status: endpoint({
    method: 'GET',
    path: '/operator/status',
    summary: 'Whether the service works, and what is planned',
    access: 'public',
    limit: { max: 120, minutes: 5 },
    response: z.object({
      checks: z.array(
        z.object({ name: z.enum(['service', 'database', 'background', 'backups']), ok: z.boolean() }),
      ),
      notices: z.array(Notice),
      /** Problems of the last 30 days that are over, newest first. */
      past: z.array(Notice),
    }),
  }),
}

export const subscriptionApi = {
  accountState: endpoint({
    method: 'GET',
    path: '/operator/account',
    summary: 'Where this company stands and what its plan includes',
    access: 'session',
    scope: 'branch',
    response: AccountState,
  }),
  subscription: endpoint({
    method: 'GET',
    path: '/operator/subscription',
    summary: 'Plan, price, invoices and support contact',
    ...own,
    response: Subscription,
  }),
  choosePlan: endpoint({
    method: 'PUT',
    path: '/operator/subscription',
    summary: 'Choose or change the plan',
    ...own,
    wholeCompany: true,
    body: ChoosePlanInput,
    response: Ok,
  }),
  pauseSubscription: endpoint({
    method: 'POST',
    path: '/operator/subscription/pause',
    summary: 'Pause for the season',
    ...own,
    wholeCompany: true,
    body: PauseInput,
    response: Ok,
  }),
  chargeInvoice: endpoint({
    method: 'GET',
    path: '/operator/subscription/invoices/:id',
    summary: 'The tax invoice of one charge',
    ...own,
    params: IdParams,
    response: ReceiptDocument,
  }),
  resumeSubscription: endpoint({
    method: 'POST',
    path: '/operator/subscription/resume',
    summary: 'End a pause now, or cancel a coming one',
    ...own,
    wholeCompany: true,
    response: Ok,
  }),
}
