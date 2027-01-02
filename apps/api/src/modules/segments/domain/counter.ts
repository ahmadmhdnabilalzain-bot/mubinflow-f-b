/** Which price a child pays, by age or height as the house rule says. */
export function childPrice(
  measure: number,
  rules: { freeUnder: number; childUpTo: number },
): 'free' | 'child' | 'adult' {
  if (measure < rules.freeUnder) return 'free'
  return measure <= rules.childUpTo ? 'child' : 'adult'
}

/** What a meal may take from a plan: a prepaid balance, and for either kind a limit per day. */
export function mealTake(input: {
  kind: 'prepaid' | 'company'
  openFils: number
  balanceFils: number
  dailyLimitFils: number | null
  takenTodayFils: number
}): number {
  const room =
    input.dailyLimitFils === null
      ? Number.MAX_SAFE_INTEGER
      : Math.max(0, input.dailyLimitFils - input.takenTodayFils)
  const funds = input.kind === 'prepaid' ? Math.max(0, input.balanceFils) : Number.MAX_SAFE_INTEGER
  return Math.max(0, Math.min(input.openFils, room, funds))
}
