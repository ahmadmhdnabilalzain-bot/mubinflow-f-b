import { z } from 'zod'
import { Password } from '../identity/index.ts'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDate, IsoDateTime, Name, Ok } from '../shared/fields.ts'
import { PaymentInput } from './customers.ts'

/** The seller's own people. They are apart from every company: other accounts, other sessions, other screens. */
export const OPERATOR_ROLES = ['owner', 'sales', 'support'] as const
export const OperatorRole = z.enum(OPERATOR_ROLES)
export type OperatorRole = z.infer<typeof OperatorRole>

/** What a role may do. The server checks it on every request; the screens only hide with it. */
export const OPERATOR_CAPABILITIES = {
  customers_view: ['owner', 'sales', 'support'],
  customers_create: ['owner', 'sales'],
  subscriptions: ['owner', 'sales'],
  billing: ['owner', 'sales'],
  plans: ['owner'],
  support: ['owner', 'support'],
  messages: ['owner', 'support'],
  staff: ['owner'],
  business: ['owner'],
} as const satisfies Record<string, readonly OperatorRole[]>
export type OperatorCapability = keyof typeof OPERATOR_CAPABILITIES

export const operatorCan = (role: OperatorRole, capability: OperatorCapability): boolean =>
  (OPERATOR_CAPABILITIES[capability] as readonly OperatorRole[]).includes(role)

export const OperatorMember = z.object({
  id: Id,
  name: z.string(),
  email: z.string(),
  role: OperatorRole,
  twoStep: z.boolean(),
  disabled: z.boolean(),
  createdAt: IsoDateTime,
})
export type OperatorMember = z.infer<typeof OperatorMember>

export const OperatorMemberInput = z.object({
  name: Name,
  email: z.email(),
  role: OperatorRole,
  /** Needed for a new person. Leave out to keep the current one. */
  password: Password.optional(),
})
export type OperatorMemberInput = z.infer<typeof OperatorMemberInput>

export const OperatorMemberChange = OperatorMemberInput.extend({
  disabled: z.boolean().default(false),
  /** Makes the person set up two-step sign-in again, for a lost phone. */
  resetTwoStep: z.boolean().default(false),
})
export type OperatorMemberChange = z.infer<typeof OperatorMemberChange>

const Code = z.string().regex(/^\d{6}$/, '6 digits')
const Credentials = z.object({ email: z.email(), password: z.string().min(1).max(200) })
const SignedInStaff = z.object({ token: z.string(), expiresAt: IsoDateTime })

export const operatorAuthApi = {
  operatorLogin: endpoint({
    method: 'POST',
    path: '/operator/auth/login',
    summary: 'Sign in to the console of the seller',
    access: 'public',
    secret: true,
    limit: { max: 100, minutes: 5 },
    body: Credentials.extend({ code: Code.optional() }),
    response: z.union([
      SignedInStaff.extend({ next: z.literal('done') }),
      z.object({ next: z.literal('code') }),
      /** First sign-in: two-step sign-in has to be set up before anything else. */
      z.object({ next: z.literal('enrol'), secret: z.string(), uri: z.string() }),
    ]),
  }),
  operatorEnrol: endpoint({
    method: 'POST',
    path: '/operator/auth/enrol',
    summary: 'Turn on two-step sign-in for the first time, and sign in',
    access: 'public',
    secret: true,
    limit: { max: 100, minutes: 5 },
    body: Credentials.extend({ secret: z.string().regex(/^[A-Z2-7]{32}$/), code: Code }),
    response: SignedInStaff,
  }),
}

export const operatorStaffApi = {
  operatorLogout: endpoint({
    method: 'POST',
    path: '/operator/auth/logout',
    summary: 'Sign out of the console',
    access: 'operator',
    response: Ok,
  }),
  operatorMe: endpoint({
    method: 'GET',
    path: '/operator/me',
    summary: 'Who is signed in to the console',
    access: 'operator',
    response: z.object({
      id: Id,
      name: z.string(),
      email: z.string(),
      role: OperatorRole,
      /** The reseller the person works for. null: the seller itself. */
      resellerName: z.string().nullable(),
      resellerId: Id.nullable(),
    }),
  }),
  changeOperatorPassword: endpoint({
    method: 'PUT',
    path: '/operator/me/password',
    summary: 'Change my console password',
    access: 'operator',
    body: z.object({ current: z.string().min(1).max(200), next: Password }),
    response: Ok,
  }),
  listStaff: endpoint({
    method: 'GET',
    path: '/operator/staff',
    summary: "The seller's own people",
    access: 'operator',
    response: z.array(OperatorMember),
  }),
  createStaff: endpoint({
    method: 'POST',
    path: '/operator/staff',
    summary: "Add one of the seller's people",
    access: 'operator',
    body: OperatorMemberInput,
    response: OperatorMember,
  }),
  updateStaff: endpoint({
    method: 'PUT',
    path: '/operator/staff/:id',
    summary: "Change one of the seller's people",
    access: 'operator',
    params: IdParams,
    body: OperatorMemberChange,
    response: OperatorMember,
  }),
}

export const Reseller = z.object({ id: Id, name: z.string(), disabled: z.boolean(), customers: z.int() })
export type Reseller = z.infer<typeof Reseller>

export const ResellerInput = z.object({ name: Name, ownerName: Name, email: z.email(), password: Password })
export type ResellerInput = z.infer<typeof ResellerInput>

/** What a reseller owes the seller. */
export const ResellerStatement = z.object({
  name: z.string(),
  /** Of what it invoices before VAT. null: not agreed. */
  sharePercent: z.int().nullable(),
  /** Earned and not yet invoiced by the seller. Below zero after a credit. */
  unbilledFils: z.int(),
  invoices: z.array(
    z.object({
      id: Id,
      number: z.string(),
      issuedOn: IsoDate,
      dueOn: IsoDate,
      netFils: z.int(),
      totalFils: z.int(),
      paidOn: IsoDate.nullable(),
    }),
  ),
})
export type ResellerStatement = z.infer<typeof ResellerStatement>

export const resellerApi = {
  resellerStatement: endpoint({
    method: 'GET',
    path: '/operator/resellers/:id/statement',
    summary: 'What a reseller owes the seller',
    access: 'operator',
    params: IdParams,
    response: ResellerStatement,
  }),
  setResellerShare: endpoint({
    method: 'PUT',
    path: '/operator/resellers/:id/share',
    summary: 'Agree the share a reseller pays',
    access: 'operator',
    params: IdParams,
    body: z.object({ sharePercent: z.coerce.number().int().min(0).max(100).nullable() }),
    response: Ok,
  }),
  billReseller: endpoint({
    method: 'POST',
    path: '/operator/resellers/:id/invoice',
    summary: 'Invoice what a reseller owes',
    access: 'operator',
    params: IdParams,
    response: Ok,
  }),
  recordResellerPayment: endpoint({
    method: 'POST',
    path: '/operator/reseller-charges/:id/payment',
    summary: 'A reseller paid',
    access: 'operator',
    params: IdParams,
    body: PaymentInput.omit({ customerId: true }),
    response: Ok,
  }),
  listResellers: endpoint({
    method: 'GET',
    path: '/operator/resellers',
    summary: 'Firms that sell the system on',
    access: 'operator',
    response: z.array(Reseller),
  }),
  createReseller: endpoint({
    method: 'POST',
    path: '/operator/resellers',
    summary: 'Add a reseller and its first owner',
    access: 'operator',
    secret: true,
    body: ResellerInput,
    response: z.object({ id: Id }),
  }),
  endReseller: endpoint({
    method: 'DELETE',
    path: '/operator/resellers/:id',
    summary: 'End a reseller; its customers stay with the seller',
    access: 'operator',
    params: IdParams,
    response: Ok,
  }),
}
