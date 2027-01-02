/**
 * Did it get better? Two stretches of days, day by day, with an honest answer also when the numbers are too few or too
 * uneven to tell. Used to judge a change after a month and a price tried for two weeks.
 */

export type Verdict = 'up' | 'down' | 'same' | 'unclear'

/** Under this many trading days on either side nothing is said. */
export const LEAST_DAYS = 7
/** A change smaller than this is not worth acting on. */
const MATTERS = 0.05
/** Within this far either way, and sure of it, counts as no change. */
const SAME_WITHIN = 0.1

export interface Judged {
  verdict: Verdict
  /** Why nothing can be said. */
  because: 'few_days' | 'noisy' | 'nothing_before' | null
  beforePerDay: number
  afterPerDay: number
  /** How far the average moved, in basis points of what it was. Null without anything before. */
  changeBp: number | null
}

const mean = (values: readonly number[]) =>
  values.length === 0 ? 0 : values.reduce((sum, v) => sum + v, 0) / values.length

function variance(values: readonly number[]): number {
  if (values.length < 2) return 0
  const m = mean(values)
  return values.reduce((sum, v) => sum + (v - m) ** 2, 0) / (values.length - 1)
}

/**
 * `before` and `after` hold one figure for every trading day, days with nothing included. `business` is how the rest of
 * the business moved over the same two stretches (1: not at all): it is taken out of what came after.
 */
export function judge(before: readonly number[], after: readonly number[], business = 1): Judged {
  const adjusted = business > 0 ? after.map((v) => v / business) : [...after]
  const was = mean(before)
  const now = mean(adjusted)
  const judged = {
    beforePerDay: Math.round(was),
    // What actually happened is shown; the verdict is about the change the business does not explain.
    afterPerDay: Math.round(mean(after)),
    changeBp: was === 0 ? null : Math.round(((now - was) * 10_000) / Math.abs(was)),
  }
  const answer = (verdict: Verdict, because: Judged['because'] = null) => ({ ...judged, verdict, because })
  if (before.length < LEAST_DAYS || after.length < LEAST_DAYS) return answer('unclear', 'few_days')
  if (was === 0) return answer('unclear', 'nothing_before')
  // Twice the standard error of the difference: under it, chance alone explains what is seen.
  const chance = 2 * Math.sqrt(variance(before) / before.length + variance(adjusted) / adjusted.length)
  const moved = now - was
  if (Math.abs(moved) > chance && Math.abs(moved) >= MATTERS * Math.abs(was)) {
    return answer(moved > 0 ? 'up' : 'down')
  }
  return chance <= SAME_WITHIN * Math.abs(was) ? answer('same') : answer('unclear', 'noisy')
}
