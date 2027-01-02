/** How a month's profit is shared. Pure: no database, no clock. */

/** The share that holds in a month: the newest setting that started by then. */
export function shareIn(
  month: string,
  settings: readonly { fromMonth: string; shareBp: number; setAt: string }[],
): number {
  let best: { fromMonth: string; shareBp: number; setAt: string } | null = null
  for (const s of settings) {
    if (s.fromMonth > month) continue
    if (!best || s.fromMonth > best.fromMonth || (s.fromMonth === best.fromMonth && s.setAt > best.setAt))
      best = s
  }
  return best?.shareBp ?? 0
}

/**
 * Each partner's part of a profit or a loss, in whole fils, so that together they are exactly the part of all shares.
 * What no partner holds stays with the business. The fils left over by rounding go to the largest remainders.
 */
export function splitProfit(profitFils: number, sharesBp: readonly number[]): number[] {
  const sign = profitFils < 0 ? -1 : 1
  const profit = BigInt(Math.abs(profitFils))
  const exact = sharesBp.map((bp) => profit * BigInt(bp))
  const parts = exact.map((x) => x / 10_000n)
  const total = exact.reduce((s, x) => s + x, 0n)
  // Half a fils of the whole is rounded up.
  let left = (total + 5_000n) / 10_000n - parts.reduce((s, x) => s + x, 0n)
  const order = exact
    .map((x, i) => ({ i, rest: x % 10_000n }))
    .sort((a, b) => (a.rest === b.rest ? a.i - b.i : a.rest > b.rest ? -1 : 1))
  for (const { i } of order) {
    if (left <= 0n) break
    parts[i] = (parts[i] ?? 0n) + 1n
    left -= 1n
  }
  return parts.map((p) => sign * Number(p) || 0)
}

/** 'YYYY-MM' to the next one. */
export function nextMonth(month: string): string {
  const year = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7))
  return m === 12 ? `${year + 1}-01` : `${year}-${String(m + 1).padStart(2, '0')}`
}

export function monthsFrom(from: string, to: string): string[] {
  const months: string[] = []
  for (let m = from; m <= to && months.length < 240; m = nextMonth(m)) months.push(m)
  return months
}

interface Holding {
  fromMonth: string
  endedMonth: string | null
  shares: readonly { fromMonth: string; shareBp: number; setAt: string }[]
}

export const shareHeld = (p: Holding, month: string): number =>
  month < p.fromMonth || (p.endedMonth !== null && month > p.endedMonth) ? 0 : shareIn(month, p.shares)

/** The first month from `since` in which the partners together would hold more than all of it. */
export function overShared(partners: readonly Holding[], since: string): string | null {
  // Shares only change where somebody joins, leaves or gets a new share.
  const changes = partners.flatMap((p) => [
    p.fromMonth,
    ...p.shares.map((s) => s.fromMonth),
    ...(p.endedMonth ? [nextMonth(p.endedMonth)] : []),
  ])
  const months = [...new Set([since, ...changes])].filter((m) => m >= since).sort()
  return months.find((m) => partners.reduce((s, p) => s + shareHeld(p, m), 0) > 10_000) ?? null
}
