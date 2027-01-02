/**
 * The last VAT period that has ended before a day. Periods are one month, or three months starting in the month the
 * certificate names (1 January, 2 February, 3 March).
 */
export function endedVatPeriod(
  today: string,
  months: 1 | 3,
  firstMonth: number,
): { from: string; to: string } {
  const year = Number(today.slice(0, 4))
  const month = Number(today.slice(5, 7))
  // The month, counted from year zero, in which the running period started.
  const running = year * 12 + (month - 1) - ((month - firstMonth + 12) % months)
  const first = running - months
  const start = new Date(Date.UTC(Math.floor(first / 12), first % 12, 1))
  const end = new Date(Date.UTC(Math.floor(running / 12), running % 12, 0))
  return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) }
}
