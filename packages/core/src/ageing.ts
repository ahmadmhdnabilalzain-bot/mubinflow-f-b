import { daysBetween } from './time.ts'

/** How long past its due date a bill is. */
export const AGE_GROUPS = ['not_due', 'up_to_30', 'up_to_60', 'up_to_90', 'over_90'] as const
export type AgeGroup = (typeof AGE_GROUPS)[number]

export function ageGroup(dueDate: string, today: string): AgeGroup {
  const late = daysBetween(dueDate, today)
  if (late <= 0) return 'not_due'
  if (late <= 30) return 'up_to_30'
  if (late <= 60) return 'up_to_60'
  return late <= 90 ? 'up_to_90' : 'over_90'
}
