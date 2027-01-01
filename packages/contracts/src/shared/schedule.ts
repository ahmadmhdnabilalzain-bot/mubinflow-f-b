import { z } from 'zod'

const Hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
/** When something applies. Times are UAE time. An end before the start runs past midnight. */
export const WeeklySchedule = z.object({
  /** 0 is Sunday. Empty means every day. */
  days: z.array(z.int().min(0).max(6)).default([]),
  from: Hhmm.nullish(),
  to: Hhmm.nullish(),
  /** First and last date, YYYY-MM-DD. */
  startsOn: z.iso.date().nullish(),
  endsOn: z.iso.date().nullish(),
})
export type WeeklySchedule = z.infer<typeof WeeklySchedule>
