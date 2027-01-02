import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDate, Name, Ok, OptionalText } from '../shared/fields.ts'

/** Partners of the business: their share, what was paid out, and a statement each month. */

const Month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'month')
/** Rates are basis points: 2500 is 25%. */
const ShareBp = z.int().min(1).max(10_000)

export const PARTNER_MONEY = ['bank', 'cash_safe', 'petty_cash'] as const

export const PartnerInput = z.object({
  name: Name,
  userId: Id.nullish(),
  fromMonth: Month,
  shareBp: ShareBp,
})
export type PartnerInput = z.input<typeof PartnerInput>

export const PartnerChangeInput = z.object({
  name: Name,
  userId: Id.nullable(),
  /** The last month they were a partner. Empty while they are. */
  endedMonth: Month.nullable(),
})

export const PartnerShareInput = z.object({ fromMonth: Month, shareBp: z.int().min(0).max(10_000) })

export const PartnerPaymentInput = z.object({
  date: IsoDate,
  kind: z.enum(['paid_out', 'put_in']),
  amountFils: z.int().positive(),
  money: z.enum(PARTNER_MONEY),
  note: OptionalText,
})
export type PartnerPaymentInput = z.input<typeof PartnerPaymentInput>

export const PartnerPayment = z.object({
  id: Id,
  date: IsoDate,
  kind: z.enum(['paid_out', 'put_in']),
  amountFils: z.number(),
  money: z.enum(PARTNER_MONEY),
  note: z.string().nullable(),
  cancelled: z.boolean(),
  byName: z.string(),
})
export type PartnerPayment = z.infer<typeof PartnerPayment>

export const PartnerMonth = z.object({
  month: Month,
  /** The profit of the whole business that month. */
  profitFils: z.number(),
  shareBp: z.number(),
  shareFils: z.number(),
  paidOutFils: z.number(),
  putInFils: z.number(),
  /** Shares so far, less what was paid out. Money put in is listed apart. */
  balanceFils: z.number(),
})
export type PartnerMonth = z.infer<typeof PartnerMonth>

export const PartnerStatement = z.object({
  partnerId: Id,
  name: z.string(),
  month: Month,
  /** The month is not over, or the books of it are not closed. */
  soFar: z.boolean(),
  openingFils: z.number(),
  thisMonth: PartnerMonth,
  payments: z.array(PartnerPayment),
  history: z.array(PartnerMonth),
})
export type PartnerStatement = z.infer<typeof PartnerStatement>

export const Partner = z.object({
  id: Id,
  name: z.string(),
  userId: Id.nullable(),
  userName: z.string().nullable(),
  fromMonth: Month,
  endedMonth: Month.nullable(),
  shareBp: z.number(),
  balanceFils: z.number(),
})
export type Partner = z.infer<typeof Partner>

export const Partners = z.object({
  partners: z.array(Partner),
  /** Shares of all partners this month. Never over 10000. */
  sharedBp: z.number(),
  /** Money the owners took out that is not written against any partner. */
  unassignedOutFils: z.number(),
  users: z.array(z.object({ id: Id, name: z.string() })),
})
export type Partners = z.infer<typeof Partners>

const Keep = 'ledger.partners'
const Own = 'ledger.partner_own'
const cloud = { only: 'cloud' as const, wholeCompany: true }
const MonthQuery = z.object({ month: Month.optional() })

export const partnersApi = {
  list: endpoint({
    ...cloud,
    method: 'GET',
    path: '/ledger/partners',
    summary: 'The partners with their shares and what is still owed to each',
    access: Keep,
    response: Partners,
  }),
  add: endpoint({
    ...cloud,
    method: 'POST',
    path: '/ledger/partners',
    summary: 'Add a partner',
    access: Keep,
    body: PartnerInput,
    response: z.object({ id: Id }),
  }),
  change: endpoint({
    ...cloud,
    method: 'PUT',
    path: '/ledger/partners/:id',
    summary: 'Change a partner, or end the partnership',
    access: Keep,
    params: IdParams,
    body: PartnerChangeInput,
    response: Ok,
  }),
  share: endpoint({
    ...cloud,
    method: 'POST',
    path: '/ledger/partners/:id/shares',
    summary: 'A new share from a month',
    access: Keep,
    params: IdParams,
    body: PartnerShareInput,
    response: Ok,
  }),
  pay: endpoint({
    ...cloud,
    method: 'POST',
    path: '/ledger/partners/:id/payments',
    summary: 'Money paid out to a partner, or put in by them. Booked in the accounts once',
    access: Keep,
    params: IdParams,
    body: PartnerPaymentInput,
    response: Ok,
  }),
  cancelPayment: endpoint({
    ...cloud,
    method: 'POST',
    path: '/ledger/partner-payments/:id/cancel',
    summary: 'Take back a payment written by mistake, by an opposite entry',
    access: Keep,
    params: IdParams,
    response: Ok,
  }),
  statement: endpoint({
    ...cloud,
    method: 'GET',
    path: '/ledger/partners/:id/statement',
    summary: 'One partner’s statement of a month',
    access: Keep,
    params: IdParams,
    query: MonthQuery,
    response: PartnerStatement,
  }),
  mine: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/ledger/my-share',
    summary: 'My own statement as a partner',
    access: Own,
    query: MonthQuery,
    response: z.array(PartnerStatement),
  }),
}
