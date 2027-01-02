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
    /**
     * Change in the end-of-service provision this month: what was earned, less what a leaver's
     * settlement (inside grossFils) used up. It can be negative.
     */
    gratuityFils: z.int(),
    employerPensionFils: z.int(),
    byBranch: z.array(z.object({ branchId: Id.nullable(), grossFils: z.int() })),
    dueOn: IsoDate,
    /** Part of grossFils that is guests' tips passed on, not the company's own cost. */
    tipsFils: z.int().optional(),
    /** Part of deductionsFils that pays salary advances back. */
    advancesRepaidFils: z.int().optional(),
    /** Part of deductionsFils that is the employees' own pension share, owed to the pension fund. */
    employeePensionFils: z.int().optional(),
  }),
  'people.payroll_paid': z.object({ payrollId: Id, paidOn: IsoDate, netFils: z.int() }),
  /** Health cards, training or who works where changed, for these people. */
  'people.certificates_changed': z.object({ staffIds: z.array(Id) }),
  'people.advance_paid': z.object({
    advanceId: Id,
    staffId: Id,
    amountFils: z.int(),
    paidOn: IsoDate,
    /** Where the person works, which says which company lent it. */
    branchId: Id.nullish(),
  }),
} satisfies EventDefs
