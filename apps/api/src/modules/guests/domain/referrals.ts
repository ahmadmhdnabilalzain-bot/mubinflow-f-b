/** Whether one bill of a friend earns the reward: paid for in time, and big enough after anything given back. */
export function qualifies(
  bill: { businessDay: string; leftFils: number },
  rule: { from: string; to: string; minFils: number },
): boolean {
  return (
    bill.businessDay >= rule.from && bill.businessDay <= rule.to && bill.leftFils >= Math.max(1, rule.minFils)
  )
}
