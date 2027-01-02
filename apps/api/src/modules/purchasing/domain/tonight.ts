/**
 * How much to order tonight, and why. Pure.
 *
 * The goods must last from tomorrow until the delivery after the one being ordered. What a day will use is what the
 * same weekday used in the weeks before, raised when more guests are booked than usually are on that weekday.
 */
import { addDays } from '@mubinflow/core'
import { packsFor, priceOfPacks, qtyOf } from './amounts.ts'

const WEEKS = 4
const LOOK_BACK_WEEKS = 8
const MAX_TOP_UPS = 500

const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay()

/** The first day on or after `from` on which the supplier delivers. No days listed means every day. */
export function nextDelivery(from: string, deliveryDays: readonly number[]): string {
  let day = from
  for (let i = 0; i < 7 && deliveryDays.length > 0 && !deliveryDays.includes(weekday(day)); i++) {
    day = addDays(day, 1)
  }
  return day
}

export function orderWindow(today: string, leadDays: number, deliveryDays: readonly number[]) {
  const arrivesOn = nextDelivery(addDays(today, Math.max(1, leadDays)), deliveryDays)
  const until = addDays(nextDelivery(addDays(arrivesOn, 1), deliveryDays), -1)
  const days: string[] = []
  for (let day = addDays(today, 1); day <= until; day = addDays(day, 1)) days.push(day)
  return { arrivesOn, until, days }
}

export interface History {
  /** The first day this ingredient was ever used, as far back as was looked. */
  firstUsed: string | null
  usedOn: ReadonlyMap<string, number>
  /** Guests served and guests booked, by day. */
  covers: ReadonlyMap<string, number>
  booked: ReadonlyMap<string, number>
}

export interface Expected {
  /** What booked events will take, and what a holiday or Ramadan adds or takes off. */
  eventQty?: number
  seasonQty?: number
  usualQty: number
  extraQty: number
  extraGuests: number
  /** How many same weekdays the usual figure rests on. */
  weeks: number
}

const mean = (values: readonly number[]) =>
  values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0

export function expectedUse(day: string, today: string, history: History): Expected {
  const past: string[] = []
  for (let k = 1; k <= LOOK_BACK_WEEKS + 2 && past.length < WEEKS; k++) {
    const then = addDays(day, -7 * k)
    if (then < today && history.firstUsed !== null && then >= history.firstUsed) past.push(then)
  }
  // Too new to have a same weekday: an ordinary day of what there is.
  const days = past.length
    ? past
    : history.firstUsed === null
      ? []
      : Array.from({ length: LOOK_BACK_WEEKS * 7 }, (_, i) => addDays(today, -i - 1)).filter(
          (d) => d >= (history.firstUsed ?? ''),
        )
  const usual = mean(days.map((d) => history.usedOn.get(d) ?? 0))
  const covers = mean(days.map((d) => history.covers.get(d) ?? 0))
  const extraGuests = Math.max(
    0,
    Math.round((history.booked.get(day) ?? 0) - mean(days.map((d) => history.booked.get(d) ?? 0))),
  )
  return {
    usualQty: Math.round(usual),
    extraQty: covers > 0 ? Math.round((usual * extraGuests) / covers) : 0,
    extraGuests,
    weeks: past.length,
  }
}

export interface Wanted {
  ingredientId: string
  haveQty: number
  onOrderQty: number
  /** Never to go under this. */
  keepQty: number
  shelfLifeDays: number | null
  packQty: number
  priceFils: number
  days: readonly Expected[]
}

export interface Planned<T extends Wanted> {
  of: T
  eventQty: number
  seasonQty: number
  usualQty: number
  extraQty: number
  extraGuests: number
  weeks: number
  packs: number
  /** Of those, added to reach the supplier's minimum. */
  toppedUpPacks: number
}

const sum = (values: readonly number[]) => values.reduce((s, v) => s + v, 0)

export function planOrder<T extends Wanted>(wanted: readonly T[], minOrderFils: number) {
  const lines: Planned<T>[] = wanted.flatMap((w) => {
    const usualQty = sum(w.days.map((d) => d.usualQty))
    const extraQty = sum(w.days.map((d) => d.extraQty))
    const eventQty = sum(w.days.map((d) => d.eventQty ?? 0))
    const seasonQty = sum(w.days.map((d) => d.seasonQty ?? 0))
    const short = usualQty + extraQty + eventQty + seasonQty + w.keepQty - w.haveQty - w.onOrderQty
    if (short <= 0) return []
    return [
      {
        of: w,
        eventQty,
        seasonQty,
        usualQty,
        extraQty,
        extraGuests: sum(w.days.map((d) => d.extraGuests)),
        weeks: Math.min(...w.days.map((d) => d.weeks), WEEKS),
        packs: packsFor(short, w.packQty),
        toppedUpPacks: 0,
      },
    ]
  })
  const total = () => sum(lines.map((l) => priceOfPacks(l.of.priceFils, l.packs)))
  const daily = (l: Planned<T>) =>
    (l.usualQty + l.extraQty + l.eventQty + l.seasonQty) / Math.max(1, l.of.days.length)
  const lasts = (l: Planned<T>, packs: number) =>
    (l.of.haveQty + l.of.onOrderQty + qtyOf(l.of.packQty, packs)) / daily(l)
  // Up to the minimum with what will be used soonest, never more of anything than keeps.
  for (let i = 0; i < MAX_TOP_UPS && lines.length > 0 && total() < minOrderFils; i++) {
    const [next] = lines
      .filter(
        (l) =>
          daily(l) > 0 &&
          l.of.priceFils > 0 &&
          (l.of.shelfLifeDays === null || lasts(l, l.packs + 1_000) <= l.of.shelfLifeDays),
      )
      .sort((a, b) => lasts(a, a.packs) - lasts(b, b.packs))
    if (!next) break
    next.packs += 1_000
    next.toppedUpPacks += 1_000
  }
  const totalFils = total()
  return { lines, totalFils, shortOfMinimumFils: Math.max(0, minOrderFils - totalFils) }
}
