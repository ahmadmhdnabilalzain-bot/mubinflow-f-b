/** What each person will cost in the year ahead: papers to renew, the flight ticket and end of service. */
import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IsoDate, Ok } from '../shared/fields.ts'
import { Person } from './jobs.ts'

export const STAFF_COST_KINDS = [
  'visa',
  'labour_card',
  'emirates_id',
  'health_card',
  'health_insurance',
  'food_training',
  'ticket',
] as const
export const StaffCostKind = z.enum(STAFF_COST_KINDS)
export type StaffCostKind = z.infer<typeof StaffCostKind>

const Price = z.int().min(0).max(10_000_000).nullable().default(null)

/** What one renewal, or a year's ticket, costs this company. Empty until somebody says. */
export const StaffCostPrices = z.object({
  visa: Price,
  labour_card: Price,
  emirates_id: Price,
  health_card: Price,
  health_insurance: Price,
  food_training: Price,
  ticket: Price,
})
export type StaffCostPrices = z.infer<typeof StaffCostPrices>

export const StaffCosts = z.object({
  /** The twelve months shown, as YYYY-MM, this month first. */
  months: z.array(z.string()),
  prices: StaffCostPrices,
  people: z.array(
    z.object({
      staff: Person,
      items: z.array(
        z.object({
          month: z.string(),
          kind: z.enum([...STAFF_COST_KINDS, 'end_of_service']),
          /** The day the paper runs out or the ticket falls due. */
          date: IsoDate,
          /** Null where no price has been entered. */
          amountFils: z.int().nullable(),
          overdue: z.boolean(),
        }),
      ),
    }),
  ),
  /** People whose end of service cannot be worked out, having no pay recorded. */
  noPay: z.array(z.object({ id: Id, name: z.string(), nameAr: z.string().nullable() })),
})
export type StaffCosts = z.infer<typeof StaffCosts>

export const costsApi = {
  staffCosts: endpoint({
    method: 'GET',
    path: '/people/costs',
    summary: 'What each person will cost over the next twelve months',
    access: 'people.view_pay',
    only: 'cloud',
    response: StaffCosts,
  }),
  saveStaffCostPrices: endpoint({
    method: 'PUT',
    path: '/people/cost-prices',
    summary: 'What a renewal and a ticket cost',
    access: 'people.manage_pay',
    wholeCompany: true,
    only: 'cloud',
    body: StaffCostPrices,
    response: Ok,
  }),
}
