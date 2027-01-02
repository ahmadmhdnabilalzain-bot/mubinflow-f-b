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
  ]),
  on: IsoDate,
})

export const AccountState = z.object({
  level: AccountLevelSchema,
  reason: AccountReasonSchema,
  warnings: z.array(AccountWarning),
  /** What the plan includes. Screens hide the rest. */
  features: z.array(z.enum(PLAN_FEATURES)),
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
    phone: z.string().nullable(),
    email: z.string().nullable(),
    hours: z.string().nullable(),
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
    body: SupportGrantInput,
    response: SupportGrant,
  }),
  endSupport: endpoint({
    method: 'DELETE',
    path: '/operator/support-access/:id',
    summary: 'End support access at once',
    ...help,
    params: IdParams,
    response: Ok,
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
    body: ChoosePlanInput,
    response: Ok,
  }),
  pauseSubscription: endpoint({
    method: 'POST',
    path: '/operator/subscription/pause',
    summary: 'Pause for the season',
    ...own,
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
    response: Ok,
  }),
}
