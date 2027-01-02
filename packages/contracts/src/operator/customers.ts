import { z } from 'zod'
import { Password } from '../identity/index.ts'
import { endpoint } from '../shared/endpoint.ts'
import {
  Emirate,
  Id,
  IdParams,
  IsoDate,
  IsoDateTime,
  Name,
  Ok,
  OptionalText,
  VenueType,
} from '../shared/fields.ts'
import {
  AccountLevelSchema,
  AccountReasonSchema,
  AddonCodeSchema,
  Charge,
  ChoosePlanInput,
  LicenceFile,
  Notice,
  NoticeInput,
  PlanCodeSchema,
  PlanPrice,
  RuleChange,
  RuleChangeInput,
  Subscription,
} from './subscription.ts'

/** The seller's view of its customers. */

export const PROBLEM_CODES = [
  'server_silent',
  'server_behind',
  'server_error',
  'server_clock',
  'server_old',
  'backup_failed',
  'backup_missing',
  'jobs_failing',
  'events_stuck',
  'changes_clashed',
  'payment_late',
  'trial_ending',
  'account_limited',
  'help_asked',
  'leaving',
  'update_failed',
] as const
export const ProblemCode = z.enum(PROBLEM_CODES)
export const Problem = z.object({ code: ProblemCode, branchName: z.string().nullable() })
export type Problem = z.infer<typeof Problem>

export const CustomerSummary = z.object({
  id: Id,
  name: z.string(),
  createdAt: IsoDateTime,
  /** null: the customer buys from the seller itself. */
  resellerName: z.string().nullable(),
  status: z.enum(['none', 'trial', 'active']),
  plan: PlanCodeSchema.nullable(),
  level: AccountLevelSchema,
  reason: AccountReasonSchema,
  branches: z.int(),
  lastActiveAt: IsoDateTime.nullable(),
  owedFils: z.int(),
  /** The day the customer asked to leave on, while the account is still open. */
  closingOn: IsoDate.nullable(),
  /** The day the account closed. Nothing more is to be done for it. */
  closedOn: IsoDate.nullable(),
  problems: z.array(Problem),
})
export type CustomerSummary = z.infer<typeof CustomerSummary>

export const CustomerBranch = z.object({
  id: Id,
  name: z.string(),
  emirate: Emirate,
  status: z.enum(['active', 'paused', 'closed']),
  lastSaleAt: IsoDateTime.nullable(),
  server: z
    .object({
      name: z.string(),
      version: z.string().nullable(),
      state: z.string(),
      lastSeenAt: IsoDateTime.nullable(),
      waitingChanges: z.int(),
      lastError: z.string().nullable(),
      lastBackupAt: IsoDateTime.nullable(),
      lastBackupOk: z.boolean().nullable(),
    })
    .nullable(),
})
export type CustomerBranch = z.infer<typeof CustomerBranch>

export const CustomerDetail = CustomerSummary.extend({
  legalName: z.string(),
  trn: z.string().nullable(),
  ownerName: z.string().nullable(),
  ownerEmail: z.string().nullable(),
  ownerPhone: z.string().nullable(),
  venues: z.array(CustomerBranch),
  subscription: Subscription,
  charges: z.array(Charge),
  /** Until when the customer lets support look. */
  /** What the customer wrote when asking support in. */
  supportReason: z.string().nullable(),
  supportUntil: IsoDateTime.nullable(),
  history: z.array(z.object({ at: IsoDateTime, staffName: z.string(), action: z.string() })),
})
export type CustomerDetail = z.infer<typeof CustomerDetail>

export const NewCustomer = z.object({
  companyName: Name,
  ownerName: Name,
  email: z.email(),
  password: Password,
  language: z.enum(['en', 'ar']).default('en'),
  branchName: Name,
  emirate: Emirate,
  venueType: VenueType,
})
export type NewCustomer = z.infer<typeof NewCustomer>

export const PaymentInput = z.object({
  customerId: Id,
  paidOn: IsoDate,
  method: z.enum(['bank_transfer', 'cheque', 'cash', 'payment_link']),
  reference: z.string().trim().max(100).nullish(),
})
export type PaymentInput = z.infer<typeof PaymentInput>

export const CancelCharge = z.object({ customerId: Id, reason: z.string().trim().min(3).max(300) })

export const OpenCharge = Charge.extend({ customerId: Id, customerName: z.string() })
export type OpenCharge = z.infer<typeof OpenCharge>

export const TrialInput = z.object({ endsOn: IsoDate })
export const SuspendInput = z.object({ from: IsoDate, reason: z.string().trim().min(3).max(300) })

export const SellerBusiness = z.object({
  companyName: z.string().nullable(),
  legalName: z.string().nullable(),
  trn: z.string().nullable(),
  address: z.string().nullable(),
  emirate: Emirate.nullable(),
  trialDays: z.int(),
  pausePercent: z.int(),
  supportPhone: z.string().nullable(),
  supportEmail: z.string().nullable(),
  supportHours: z.string().nullable(),
  supportUrgentHours: z.int().nullable(),
  supportNormalHours: z.int().nullable(),
  uptimeTargetPercent: z.number().nullable(),
  /** Who signs in to the seller's own books. null until one is chosen. */
  booksEmail: z.string().nullable(),
  /** Venue servers check licences with this. */
  licenceKey: z.string(),
})
export type SellerBusiness = z.infer<typeof SellerBusiness>

export const SellerBusinessInput = z.object({
  companyName: Name,
  legalName: Name,
  trn: z
    .string()
    .regex(/^1\d{13}3$/, '15 digits, starting with 1 and ending with 3')
    .nullish(),
  address: z.string().trim().min(3).max(300),
  emirate: Emirate,
  trialDays: z.coerce.number().int().min(1).max(90),
  pausePercent: z.coerce.number().int().min(0).max(100),
  supportPhone: OptionalText,
  supportEmail: z.email().nullish(),
  supportHours: OptionalText,
  /** Within how many hours a customer hears back. Published to customers where given. */
  supportUrgentHours: z.int().min(1).max(720).nullish(),
  supportNormalHours: z.int().min(1).max(720).nullish(),
  /** What the status page says the seller aims for, in percent of the time. The seller's alone. */
  uptimeTargetPercent: z.number().min(90).max(100).nullish(),
})
export type SellerBusinessInput = z.infer<typeof SellerBusinessInput>

/** When backups last passed a restore drill: put back beside the running database with every total compared. */
const Drill = z.object({ lastGoodAt: IsoDateTime.nullable(), failing: z.boolean() })
export const RestoreDrills = z.object({
  /** This cloud's own. Null for a reseller, and where somebody else looks after the backups. */
  cloud: Drill.nullable(),
  venues: z.array(Drill.extend({ companyName: z.string(), branchName: z.string() })),
})
export type RestoreDrills = z.infer<typeof RestoreDrills>

const staff = { access: 'operator' } as const

export const customersApi = {
  listCustomers: endpoint({
    method: 'GET',
    path: '/operator/customers',
    summary: 'Every customer, the ones that need attention first',
    ...staff,
    response: z.array(CustomerSummary),
  }),
  customer: endpoint({
    method: 'GET',
    path: '/operator/customers/:id',
    summary: 'One customer with branches, venue servers, invoices and history',
    ...staff,
    params: IdParams,
    response: CustomerDetail,
  }),
  createCustomer: endpoint({
    method: 'POST',
    path: '/operator/customers',
    summary: 'Sign a customer up, on a trial',
    ...staff,
    secret: true,
    body: NewCustomer,
    response: z.object({ id: Id }),
  }),
  setCustomerPlan: endpoint({
    method: 'PUT',
    path: '/operator/customers/:id/plan',
    summary: "Set a customer's plan",
    ...staff,
    params: IdParams,
    body: ChoosePlanInput,
    response: Ok,
  }),
  setCustomerTrial: endpoint({
    method: 'PUT',
    path: '/operator/customers/:id/trial',
    summary: 'Give or extend a trial',
    ...staff,
    params: IdParams,
    body: TrialInput,
    response: Ok,
  }),
  suspendCustomer: endpoint({
    method: 'PUT',
    path: '/operator/customers/:id/suspension',
    summary: 'Announce that an account stops',
    ...staff,
    params: IdParams,
    body: SuspendInput,
    response: Ok,
  }),
  unsuspendCustomer: endpoint({
    method: 'DELETE',
    path: '/operator/customers/:id/suspension',
    summary: 'Let an account sell again',
    ...staff,
    params: IdParams,
    response: Ok,
  }),
  openCharges: endpoint({
    method: 'GET',
    path: '/operator/charges',
    summary: 'Invoices waiting for payment, the oldest first',
    ...staff,
    response: z.array(OpenCharge),
  }),
  billCustomer: endpoint({
    method: 'POST',
    path: '/operator/customers/:id/charges',
    summary: 'Write the next invoice now, if one is due',
    ...staff,
    params: IdParams,
    response: z.object({ invoiceNumber: z.string().nullable() }),
  }),
  recordPayment: endpoint({
    method: 'POST',
    path: '/operator/charges/:id/payment',
    summary: 'Note that an invoice was paid',
    ...staff,
    params: IdParams,
    body: PaymentInput,
    response: Ok,
  }),
  cancelCharge: endpoint({
    method: 'POST',
    path: '/operator/charges/:id/cancel',
    summary: 'Take an invoice back with a credit note',
    ...staff,
    params: IdParams,
    body: CancelCharge,
    response: Ok,
  }),
  enterAccount: endpoint({
    method: 'POST',
    path: '/operator/customers/:id/support-session',
    summary: "Look into a customer's account, while they allow it",
    ...staff,
    secret: true,
    params: IdParams,
    response: z.object({ token: z.string(), expiresAt: IsoDateTime }),
  }),
  issueLicence: endpoint({
    method: 'POST',
    path: '/operator/licences',
    summary: 'Write a licence file for a server that runs without the cloud',
    ...staff,
    body: z.object({
      installationId: Id,
      branchId: Id,
      plan: PlanCodeSchema,
      addons: z.array(AddonCodeSchema).default([]),
      validUntil: IsoDate,
    }),
    response: LicenceFile,
  }),
  operatorNotices: endpoint({
    method: 'GET',
    path: '/operator/notices',
    summary: 'Messages to all customers',
    ...staff,
    response: z.array(Notice),
  }),
  saveNotice: endpoint({
    method: 'PUT',
    path: '/operator/notices/:id',
    summary: 'Write or change a message to all customers',
    ...staff,
    params: IdParams,
    body: NoticeInput,
    response: Notice,
  }),
  resolveNotice: endpoint({
    method: 'POST',
    path: '/operator/notices/:id/resolve',
    summary: 'Say that it is over',
    ...staff,
    params: IdParams,
    response: Ok,
  }),
  rules: endpoint({
    method: 'GET',
    path: '/operator/rules',
    summary: 'Rules that changed, as written for customers',
    ...staff,
    response: z.array(RuleChange),
  }),
  saveRule: endpoint({
    method: 'PUT',
    path: '/operator/rules/:id',
    summary: 'Write up a rule that changed',
    ...staff,
    params: IdParams,
    body: RuleChangeInput,
    response: Ok,
  }),
  withdrawRule: endpoint({
    method: 'POST',
    path: '/operator/rules/:id/withdraw',
    summary: 'Take a rule note back',
    ...staff,
    params: IdParams,
    response: Ok,
  }),
  saveBooksLogin: endpoint({
    method: 'PUT',
    path: '/operator/business/books',
    summary: "Choose who signs in to the seller's own books",
    ...staff,
    secret: true,
    body: z.object({ email: z.email(), password: Password }),
    response: Ok,
  }),
  operatorPlans: endpoint({
    method: 'GET',
    path: '/operator/plans',
    summary: 'The price list',
    ...staff,
    response: z.array(PlanPrice),
  }),
  savePlanPrice: endpoint({
    method: 'PUT',
    path: '/operator/plans/:code',
    summary: 'Change a price. Subscriptions keep the price they agreed.',
    ...staff,
    params: z.object({ code: z.string().max(40) }),
    body: z.object({ monthlyFils: z.int().min(0), yearlyFils: z.int().min(0) }),
    response: Ok,
  }),
  restoreDrills: endpoint({
    method: 'GET',
    path: '/operator/drills',
    summary: 'When the backups of this cloud and of venue servers last passed a restore drill',
    ...staff,
    response: RestoreDrills,
  }),
  sellerBusiness: endpoint({
    method: 'GET',
    path: '/operator/business',
    summary: "The seller's own business",
    ...staff,
    response: SellerBusiness,
  }),
  saveSellerBusiness: endpoint({
    method: 'PUT',
    path: '/operator/business',
    summary: "Change the seller's own business",
    ...staff,
    body: SellerBusinessInput,
    response: Ok,
  }),
}
