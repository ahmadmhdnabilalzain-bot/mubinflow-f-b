import { addDays } from '@mubinflow/core'
import { judge } from './compare.ts'

/** A change is judged 30 days after: the four weeks after it beside the four weeks before. */
export const WINDOW_DAYS = 28
export const JUDGED_AFTER_DAYS = 30

export const judgedOn = (day: string) => addDays(day, JUDGED_AFTER_DAYS)

export const windows = (day: string) => ({
  before: { from: addDays(day, -WINDOW_DAYS), to: addDays(day, -1) },
  after: { from: addDays(day, 1), to: addDays(day, WINDOW_DAYS) },
})

export interface Series {
  /** One figure for every trading day of the stretch, days with nothing of the thing included. */
  before: number[]
  after: number[]
}

/** How the rest moved: its average a trading day after, over before. 1 when nothing says. */
export function movement(rest: Series): number {
  const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0)
  const before = mean(rest.before)
  const after = mean(rest.after)
  return before > 0 && after > 0 ? after / before : 1
}

export const verdictOf = (series: Series, rest: Series | null) =>
  judge(series.before, series.after, rest ? movement(rest) : 1)
