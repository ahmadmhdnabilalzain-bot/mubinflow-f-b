/** Who has been working too much: late nights, short rests and long weeks, told before they leave. */
import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Ok } from '../shared/fields.ts'
import { Hhmm, Person } from './jobs.ts'

/** The venue's own figures. The law sets no shortest rest and no number of late nights. */
export const StrainLimits = z.object({
  /** Work that ends after this counts as a late night. Before midday it means after midnight. */
  lateAfter: Hhmm.default('00:00'),
  /** Late nights in the last four weeks. */
  lateNights: z.int().min(1).max(28).default(10),
  /** Hours off between two days' work, and how often less than that is too often. */
  restHours: z.int().min(4).max(16).default(11),
  shortRests: z.int().min(1).max(28).default(2),
  /** Hours in any seven days. */
  weekHours: z.int().min(20).max(100).default(54),
})
export type StrainLimits = z.infer<typeof StrainLimits>

export const StrainFlag = z.enum(['late_nights', 'short_rest', 'long_week'])
export type StrainFlag = z.infer<typeof StrainFlag>

export const StrainView = z.object({
  limits: StrainLimits,
  /** Only those over a limit. */
  people: z.array(
    z.object({
      staff: Person,
      flags: z.array(StrainFlag),
      lateNights: z.int(),
      shortRests: z.int(),
      shortestRestMinutes: z.int().nullable(),
      /** The most worked in any seven days of the four weeks. */
      maxWeekMinutes: z.int(),
    }),
  ),
})
export type StrainView = z.infer<typeof StrainView>

export const strainApi = {
  strain: endpoint({
    method: 'GET',
    path: '/people/strain',
    summary: 'Who worked too much in the last four weeks',
    access: 'people.manage_attendance',
    scope: 'branch',
    response: StrainView,
  }),
  saveStrainLimits: endpoint({
    method: 'PUT',
    path: '/people/strain-limits',
    summary: 'When work counts as too much here',
    access: 'people.manage_attendance',
    scope: 'branch',
    body: StrainLimits,
    response: Ok,
  }),
}
