import { addDays } from '@mubinflow/core'

export type Every = 'day' | 'week' | 'month'

/** The last whole period before today: yesterday, the Monday to Sunday before, or the month before. */
export function lastWholePeriod(every: Every, today: string): { from: string; to: string } {
  if (every === 'day') return { from: addDays(today, -1), to: addDays(today, -1) }
  if (every === 'week') {
    // 0 is Monday.
    const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7
    const to = addDays(today, -weekday - 1)
    return { from: addDays(to, -6), to }
  }
  const to = addDays(`${today.slice(0, 7)}-01`, -1)
  return { from: `${to.slice(0, 7)}-01`, to }
}
