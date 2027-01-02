import { addDays } from '@mubinflow/core'

/** Plain statistics about what sells: no outside service, and never a number when there is too little to go on. */

export const DAY_PARTS = ['morning', 'midday', 'evening', 'late'] as const
export type DayPart = (typeof DAY_PARTS)[number]

/** Where an hour of the day falls. Hours before the branch closes its day still belong to the night before. */
export function partOf(hour: number, closingHour: number): DayPart {
  if (hour < closingHour || hour >= 22) return 'late'
  if (hour < 11) return 'morning'
  return hour < 16 ? 'midday' : 'evening'
}

export interface Calendar {
  isRamadan(date: string): boolean
  /** The name of the public holiday on this date, in English. */
  holiday(date: string): string | undefined
}

export type DayKind = 'normal' | 'ramadan' | 'holiday' | 'eid'

export function kindOf(date: string, calendar: Calendar): DayKind {
  const name = calendar.holiday(date)
  if (name) return name.startsWith('Eid') || name === 'Arafat Day' ? 'eid' : 'holiday'
  return calendar.isRamadan(date) ? 'ramadan' : 'normal'
}

export interface DemandDay {
  guests: number
  /** Milli portions sold of each dish, one number per day part. */
  dishes: ReadonlyMap<string, readonly number[]>
}
export type DemandHistory = ReadonlyMap<string, DemandDay>

const WANTED = 8
/** Fewer comparable days than this says nothing about an ordinary day. One earlier holiday is all there ever is. */
export const NEEDED: Record<DayKind, number> = { normal: 3, ramadan: 3, holiday: 1, eid: 1 }

const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay()

/** The earlier days this one is like, newest first. Empty when there are not enough of them. */
export function comparableDays(date: string, history: DemandHistory, calendar: Calendar): string[] {
  const kind = kindOf(date, calendar)
  const earlier = [...history.keys()].filter((d) => d < date).sort((a, b) => b.localeCompare(a))
  const of = (accept: (d: string) => boolean) => earlier.filter(accept).slice(0, WANTED)
  const sameWeekday = (d: string) => weekday(d) === weekday(date)
  let days: string[]
  if (kind === 'normal') {
    const since = addDays(date, -112)
    days = of((d) => d >= since && sameWeekday(d) && kindOf(d, calendar) === 'normal')
  } else if (kind === 'ramadan') {
    days = of((d) => sameWeekday(d) && kindOf(d, calendar) === 'ramadan')
    if (days.length < NEEDED.ramadan) days = of((d) => kindOf(d, calendar) === 'ramadan')
  } else {
    days = of((d) => calendar.holiday(d) === calendar.holiday(date))
    if (days.length === 0) days = of((d) => kindOf(d, calendar) === kind)
  }
  return days.length >= NEEDED[kind] ? days : []
}

/** Newest weighted most. */
function weighted(values: readonly number[]): number {
  const total = values.reduce((sum, _, i) => sum + values.length - i, 0)
  return total === 0 ? 0 : values.reduce((sum, v, i) => sum + v * (values.length - i), 0) / total
}

const portions = (day: DemandDay | undefined) =>
  [...(day?.dishes.values() ?? [])].reduce((sum, parts) => sum + parts.reduce((a, b) => a + b, 0), 0)

const SEASON_DAYS = 14

/**
 * How much busier this time of year is than the weeks just gone, in basis points, told by the same two times last
 * year. Null when last year is not known well enough.
 */
export function seasonFactorBp(
  date: string,
  today: string,
  history: DemandHistory,
  calendar: Calendar,
): number | null {
  const around = (middle: string) => {
    const found: number[] = []
    for (let i = -SEASON_DAYS; i <= SEASON_DAYS; i++) {
      const day = addDays(middle, i)
      const sold = history.get(day)
      if (sold && kindOf(day, calendar) === 'normal') found.push(portions(sold))
    }
    return found.length < SEASON_DAYS ? null : found.reduce((a, b) => a + b, 0) / found.length
  }
  // 364 days is a year that keeps the weekdays in place.
  const then = around(addDays(date, -364))
  const lately = around(addDays(today, -364 - SEASON_DAYS))
  if (!then || !lately) return null
  return Math.round(Math.min(1.3, Math.max(0.7, then / lately)) * 10_000)
}

/** Portions are told to a tenth: anything finer is false precision. */
const tenth = (milli: number) => Math.round(milli / 100) * 100

export interface Expected {
  basedOn: string[]
  usualGuests: number
  bookingBp: number
  dishes: Map<string, number[]>
}

/**
 * What each dish is expected to sell on one day. Bookings that already say more guests than usual raise every dish by
 * the same share. `seasonBp` comes from seasonFactorBp.
 */
export function expectDay(
  date: string,
  history: DemandHistory,
  calendar: Calendar,
  bookedGuests = 0,
  seasonBp: number | null = null,
  /** What is on in town, in basis points of an ordinary day. */
  townBp = 0,
): Expected {
  const basedOn = comparableDays(date, history, calendar)
  const days = basedOn.map((d) => history.get(d) as DemandDay)
  const usualGuests = Math.round(weighted(days.map((d) => d.guests)))
  const bookingBp =
    usualGuests > 0 && bookedGuests > usualGuests
      ? Math.round(Math.min(3, bookedGuests / usualGuests) * 10_000)
      : 10_000
  const factor = (bookingBp / 10_000) * ((seasonBp ?? 10_000) / 10_000) * (1 + townBp / 10_000)
  const ids = new Set(days.flatMap((d) => [...d.dishes.keys()]))
  const dishes = new Map(
    [...ids].map((id) => [
      id,
      DAY_PARTS.map((_, part) => tenth(weighted(days.map((d) => d.dishes.get(id)?.[part] ?? 0)) * factor)),
    ]),
  )
  return { basedOn, usualGuests, bookingBp, dishes }
}

const total = (parts: readonly number[] | undefined) => parts?.reduce((a, b) => a + b, 0) ?? 0

/**
 * How far off the same method was on the last days that traded, in basis points of what was really sold, for all
 * dishes together and for each one. Null when none of those days could have been told in advance.
 */
export function misses(
  today: string,
  history: DemandHistory,
  calendar: Calendar,
): { days: number; allBp: number | null; dishBp: Map<string, number | null> } {
  const judged: { expected: Map<string, number[]>; actual: DemandDay }[] = []
  for (let back = 1; back <= 7; back++) {
    const date = addDays(today, -back)
    const actual = history.get(date)
    if (!actual) continue
    const expected = expectDay(date, history, calendar)
    if (expected.basedOn.length > 0) judged.push({ expected: expected.dishes, actual })
  }
  const pairs = judged.flatMap((day) =>
    [...new Set([...day.expected.keys(), ...day.actual.dishes.keys()])].map((id) => ({
      id,
      expected: total(day.expected.get(id)),
      actual: total(day.actual.dishes.get(id)),
    })),
  )
  // Summed over dishes, so one dish too many and another too few do not cancel out.
  const miss = (list: readonly { expected: number; actual: number }[]) => {
    const sold = list.reduce((s, p) => s + p.actual, 0)
    return sold > 0
      ? Math.round((list.reduce((s, p) => s + Math.abs(p.expected - p.actual), 0) / sold) * 10_000)
      : null
  }
  return {
    days: judged.length,
    allBp: miss(pairs),
    dishBp: new Map([...Map.groupBy(pairs, (p) => p.id)].map(([id, list]) => [id, miss(list)])),
  }
}
