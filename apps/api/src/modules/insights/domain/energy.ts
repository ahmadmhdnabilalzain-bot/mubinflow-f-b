/**
 * Electricity, water and gas against sales. A UAE bill is a total for a month, so what runs while the venue is shut
 * can only be measured: the meter read when locking up and again on opening. Pure.
 */

export interface MeterReading {
  /** ISO time. */
  at: string
  valueMilli: number
  moment: 'closing' | 'opening'
}

export interface Night {
  /** Hour of the day in the UAE the venue was locked up and opened again. */
  fromHour: number
  toHour: number
  hours: number
  unitsMilli: number
}

const UAE_MS = 4 * 3_600_000
// Shorter than this is a reading taken twice, not a night.
const SHORTEST_HOURS = 2
const LONGEST_HOURS = 36
const uaeHour = (at: string) => new Date(Date.parse(at) + UAE_MS).getUTCHours()

/** Each closing reading with the opening reading that follows it. Readings oldest first. */
export function nights(readings: readonly MeterReading[]): Night[] {
  return readings.flatMap((closing, i) => {
    const opening = readings[i + 1]
    if (closing.moment !== 'closing' || opening?.moment !== 'opening') return []
    const hours = (Date.parse(opening.at) - Date.parse(closing.at)) / 3_600_000
    const unitsMilli = opening.valueMilli - closing.valueMilli
    // A changed meter or a forgotten day says nothing about a night.
    if (hours < SHORTEST_HOURS || hours > LONGEST_HOURS || unitsMilli < 0) return []
    return [{ fromHour: uaeHour(closing.at), toHour: uaeHour(opening.at), hours, unitsMilli }]
  })
}

/** Is this hour of the day inside the night? */
const covers = (night: Night, hour: number) =>
  night.fromHour <= night.toHour
    ? hour >= night.fromHour && hour < night.toHour
    : hour >= night.fromHour || hour < night.toHour

export interface EnergyInput {
  costFils: number
  unitsMilli: number
  days: number
  /** Net sales of each hour of the day over the whole period. */
  salesByHour: readonly number[]
  nights: readonly Night[]
}

export interface EnergyHour {
  hour: number
  /** An estimate for one day. */
  costFils: number
  salesFils: number
  closed: boolean
}

export interface Energy {
  perDayFils: number
  /** Of the net sales of the same days. Null without sales. */
  shareOfSalesBp: number | null
  /** What runs while the venue is shut, per day. Null until the meter was read on both sides of a night. */
  closedPerDayFils: number | null
  closedShareBp: number | null
  hours: EnergyHour[]
}

export function analyseEnergy(input: EnergyInput): Energy {
  const { costFils, unitsMilli, days, salesByHour } = input
  const sales = salesByHour.reduce((s, x) => s + x, 0)
  const perDay = costFils / days
  const closedHours = new Set(
    Array.from({ length: 24 }, (_, h) => h).filter(
      (h) => input.nights.filter((n) => covers(n, h)).length * 2 > input.nights.length,
    ),
  )
  const measured = input.nights.reduce((s, n) => s + n.hours, 0)
  let closedPerHour = perDay / 24
  let openPerHour = perDay / 24
  let closedPerDay: number | null = null
  if (measured > 0 && unitsMilli > 0) {
    const perUnit = costFils / unitsMilli
    const ratePerHour = input.nights.reduce((s, n) => s + n.unitsMilli, 0) / measured
    const length = measured / input.nights.length
    // Never more than the whole bill.
    closedPerDay = Math.min(perDay, ratePerHour * length * perUnit)
    closedPerHour = length > 0 ? closedPerDay / length : 0
    openPerHour = length < 24 ? (perDay - closedPerDay) / (24 - length) : 0
  }
  return {
    perDayFils: Math.round(perDay),
    shareOfSalesBp: sales > 0 ? Math.round((costFils * 10_000) / sales) : null,
    closedPerDayFils: closedPerDay === null ? null : Math.round(closedPerDay),
    closedShareBp:
      closedPerDay === null || perDay === 0 ? null : Math.round((closedPerDay * 10_000) / perDay),
    hours: Array.from({ length: 24 }, (_, hour) => ({
      hour,
      costFils: Math.round(closedHours.has(hour) ? closedPerHour : openPerHour),
      salesFils: Math.round((salesByHour[hour] ?? 0) / days),
      closed: closedHours.has(hour),
    })),
  }
}
