import { z } from 'zod'
import type { EventDefs } from '../shared/event.ts'
import { Id, IsoDate } from '../shared/fields.ts'

/** Events this module announces. Names start with "people.". */
export const peopleEvents = {
  'people.payroll_approved': z.object({
    payrollId: Id,
    /** YYYY-MM */
    month: z.string(),
    grossFils: z.int(),
    deductionsFils: z.int(),
    netFils: z.int(),
    /** End-of-service benefit earned this month. */
    gratuityFils: z.int(),
    employerPensionFils: z.int(),
    byBranch: z.array(z.object({ branchId: Id.nullable(), grossFils: z.int() })),
    dueOn: IsoDate,
  }),
  'people.payroll_paid': z.object({ payrollId: Id, paidOn: IsoDate, netFils: z.int() }),
  'people.advance_paid': z.object({ advanceId: Id, staffId: Id, amountFils: z.int(), paidOn: IsoDate }),
} satisfies EventDefs
