/**
 * How much of a usual trading day has passed, so that profit while it is still tonight counts wages and rent only up to
 * now. Charging the whole day's wages against half a day's sales shows every lunchtime as a loss.
 */
export function shareOfDay(
  /** The hours of the day that usually sell, in the UAE. */
  hoursSold: readonly number[],
  now: { hour: number; minute: number },
  closingHour: number,
): number {
  if (hoursSold.length === 0) return 1
  // The small hours before closing belong to the night before.
  const place = (hour: number) => (hour < closingHour ? hour + 24 : hour)
  const first = Math.min(...hoursSold.map(place))
  const last = Math.max(...hoursSold.map(place)) + 1
  const at = place(now.hour) + now.minute / 60
  return Math.min(1, Math.max(0, (at - first) / (last - first)))
}

/** The hour by which a usual day has sold its last, counted from the day's own midnight: 25 is one in the morning. */
export function usualLastHour(hoursSold: readonly number[], closingHour: number): number | null {
  if (hoursSold.length === 0) return null
  return Math.max(...hoursSold.map((hour) => (hour < closingHour ? hour + 24 : hour))) + 1
}
