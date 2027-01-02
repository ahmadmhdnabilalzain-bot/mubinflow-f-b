import type { BookingRules, DepositRule, GuestNeed, MealPeriod, SeatingWish } from '@mubinflow/contracts'
import { UAE_OFFSET_MINUTES } from '@mubinflow/core'

const MINUTE = 60_000
/** How many tables at most are pushed together for one party. */
const MAX_JOINED = 4

export interface TableSpec {
  id: string
  seats: number
  minSeats: number
  combinesWith: string[]
  outdoor: boolean
  smoking: boolean
  /** No step to climb on the way to it, and room for a wheelchair. */
  stepFree?: boolean
  quiet?: boolean
}
/** Tables held by somebody from start to end, in milliseconds. */
export interface Busy {
  tableIds: readonly string[]
  start: number
  end: number
}
export interface Wish {
  seating: SeatingWish
  smoking: boolean
  needs?: readonly GuestNeed[] | undefined
}
export const NO_WISH: Wish = { seating: 'any', smoking: false }

export const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))

/** The moment of a time on a business day. Minutes past 24:00 fall on the next calendar day. */
export function instant(date: string, minutes: number): number {
  return Date.parse(`${date}T00:00:00Z`) + (minutes - UAE_OFFSET_MINUTES) * MINUTE
}

const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay()

/** The sittings of one date. Empty when the branch is closed. */
export function periodsOn(rules: BookingRules, date: string): MealPeriod[] {
  if (rules.closedDates.includes(date)) return []
  const special = rules.specialDays.find((d) => date >= d.from && date <= d.to)
  const periods = special ? special.periods : rules.periods
  return periods.filter((p) => p.days.length === 0 || p.days.includes(weekday(date)))
}

export interface SlotTime {
  time: string
  /** Minutes after midnight of the business day. Over 1440 after midnight. */
  minutes: number
  at: number
  period: MealPeriod
}

export function slotsOn(rules: BookingRules, date: string): SlotTime[] {
  const slots = new Map<number, SlotTime>()
  for (const period of periodsOn(rules, date)) {
    const from = minutesOf(period.from)
    let to = minutesOf(period.to)
    if (to < from) to += 24 * 60
    for (let m = from; m <= to; m += rules.slotMinutes) {
      const clock = m % (24 * 60)
      const time = `${String(Math.floor(clock / 60)).padStart(2, '0')}:${String(clock % 60).padStart(2, '0')}`
      if (!slots.has(m)) slots.set(m, { time, minutes: m, at: instant(date, m), period })
    }
  }
  return [...slots.values()].sort((a, b) => a.minutes - b.minutes)
}

/** The minutes a chosen time stands for on a business day: 00:30 after a late sitting belongs to the night before. */
export function minutesOnDay(rules: BookingRules, date: string, time: string): number {
  const slot = slotsOn(rules, date).find((s) => s.time === time)
  return slot ? slot.minutes : minutesOf(time)
}

export function stayMinutes(rules: BookingRules, party: number, period?: MealPeriod | null): number {
  if (period?.stayMinutes) return period.stayMinutes
  const sorted = [...rules.stays].sort((a, b) => a.upTo - b.upTo)
  return (sorted.find((s) => party <= s.upTo) ?? sorted.at(-1))?.minutes ?? 120
}

/** Whether the party still fits into the quarter hour of `at`, next to those already arriving then. */
export function paceAllows(
  limit: number | null,
  arrivals: readonly { at: number; party: number }[],
  at: number,
  party: number,
): boolean {
  if (limit === null) return true
  const quarter = (ms: number) => Math.floor(ms / (15 * MINUTE))
  const already = arrivals.reduce((sum, a) => sum + (quarter(a.at) === quarter(at) ? a.party : 0), 0)
  return already + party <= limit
}

const overlaps = (busy: Busy, start: number, end: number) => busy.start < end && start < busy.end

export function freeTables(
  tables: readonly TableSpec[],
  busy: readonly Busy[],
  start: number,
  end: number,
): TableSpec[] {
  const taken = new Set(busy.filter((b) => overlaps(b, start, end)).flatMap((b) => b.tableIds))
  return tables.filter((t) => !taken.has(t.id))
}

/**
 * The tables to give a party: the smallest single table that fits, otherwise the fewest tables that can be pushed
 * together with the fewest empty chairs. What the party needs is answered where it can be: the quiet corner is given
 * up before the step-free table, and the party is seated in any case. Step-free tables are spared from everybody
 * else. Null when nothing fits.
 */
export function chooseTables(
  tables: readonly TableSpec[],
  busy: readonly Busy[],
  start: number,
  end: number,
  party: number,
  wish: Wish = NO_WISH,
): string[] | null {
  const free = freeTables(tables, busy, start, end).filter(
    (t) =>
      (wish.seating === 'any' || t.outdoor === (wish.seating === 'outdoor')) && (!wish.smoking || t.smoking),
  )
  const stepFree = wish.needs?.includes('step_free') ?? false
  const quiet = wish.needs?.includes('quiet') ?? false
  const wanted = [
    free.filter((t) => (!stepFree || t.stepFree) && (!quiet || t.quiet)),
    ...(stepFree && quiet ? [free.filter((t) => t.stepFree)] : []),
    ...(stepFree || quiet ? [free] : []),
  ]
  // Among tables of the same size the step-free one is taken last.
  const spared = stepFree ? () => 0 : (t: TableSpec) => Number(t.stepFree ?? false)
  const smallest = (pool: readonly TableSpec[]) =>
    [...pool].sort((a, b) => a.seats - b.seats || spared(a) - spared(b))[0]
  for (const among of wanted) {
    // People who did not ask to smoke go to a smoking area only when nothing else is left.
    const pools = wish.smoking ? [among] : [among.filter((t) => !t.smoking), among]
    for (const pool of pools) {
      const single = smallest(pool.filter((t) => t.seats >= party && t.minSeats <= party))
      if (single) return [single.id]
      const joined = joinTables(pool, party)
      if (joined) return joined
    }
    // A table meant for more people is better than turning the party away.
    const roomy = smallest(among.filter((t) => t.seats >= party))
    if (roomy) return [roomy.id]
  }
  return null
}

/**
 * The tables a party takes when it picks one: that table alone when the party fits, otherwise it and as few of the
 * free tables that can be pushed against it as will do. Null when even those are not enough.
 */
export function tablesWith(free: readonly TableSpec[], id: string, party: number): string[] | null {
  const byId = new Map(free.map((t) => [t.id, t]))
  const own = byId.get(id)
  if (!own) return null
  let groups = [{ ids: [id], seats: own.seats }]
  for (let size = 1; size <= MAX_JOINED; size++) {
    const fits = groups.filter((g) => g.seats >= party).sort((a, b) => a.seats - b.seats)[0]
    if (fits) return fits.ids
    const next: typeof groups = []
    const seen = new Set<string>()
    for (const group of groups) {
      for (const other of group.ids.flatMap((i) => byId.get(i)?.combinesWith ?? [])) {
        const table = byId.get(other)
        const ids = [...group.ids, other]
        const key = [...ids].sort().join()
        if (!table || group.ids.includes(other) || seen.has(key)) continue
        seen.add(key)
        next.push({ ids, seats: group.seats + table.seats })
      }
    }
    groups = next.slice(0, 200)
  }
  return null
}

function joinTables(pool: readonly TableSpec[], party: number): string[] | null {
  const byId = new Map(pool.map((t) => [t.id, t]))
  let groups = pool.map((t) => ({ ids: [t.id], seats: t.seats }))
  const seen = new Set<string>()
  for (let size = 2; size <= MAX_JOINED; size++) {
    const next: typeof groups = []
    for (const group of groups) {
      for (const id of group.ids) {
        for (const other of byId.get(id)?.combinesWith ?? []) {
          const table = byId.get(other)
          if (!table || group.ids.includes(other)) continue
          const ids = [...group.ids, other]
          const key = [...ids].sort().join()
          if (seen.has(key)) continue
          seen.add(key)
          next.push({ ids, seats: group.seats + table.seats })
        }
      }
    }
    const fits = next.filter((g) => g.seats >= party).sort((a, b) => a.seats - b.seats)[0]
    if (fits) return fits.ids
    // A venue that joins everything with everything would grow without end. This is plenty to find a fit.
    groups = next.sort((a, b) => b.seats - a.seats).slice(0, 200)
  }
  return null
}

/**
 * How long until a walk-in party of this size gets a table, given who holds which table and the parties already
 * waiting, who are served first. Null when it will not happen within `horizon` minutes.
 */
export function waitMinutes(input: {
  tables: readonly TableSpec[]
  busy: readonly Busy[]
  now: number
  ahead: readonly { party: number; stay: number }[]
  party: number
  stay: number
  horizon?: number
}): number | null {
  const { tables, now, horizon = 240 } = input
  const busy = [...input.busy]
  const earliest = (party: number, stay: number) => {
    for (let wait = 0; wait <= horizon; wait += 5) {
      const start = now + wait * MINUTE
      const ids = chooseTables(tables, busy, start, start + stay * MINUTE, party)
      if (ids) return { wait, ids, start }
    }
    return null
  }
  for (const other of input.ahead) {
    const slot = earliest(other.party, other.stay)
    if (slot) busy.push({ tableIds: slot.ids, start: slot.start, end: slot.start + other.stay * MINUTE })
  }
  return earliest(input.party, input.stay)?.wait ?? null
}

/** What is asked up front and for not coming. Taking the money happens elsewhere. */
/** The rule for a party of this size: the one with the largest size that fits. */
export const ruleFor = (rules: readonly DepositRule[], party: number): DepositRule | undefined =>
  [...rules].filter((r) => party >= r.minParty).sort((a, b) => b.minParty - a.minParty)[0]

/**
 * The rule a party is held to. Terms agreed at booking keep holding while the party is big enough for them,
 * whatever the rules say now.
 */
export const termsFor = (
  rules: readonly DepositRule[],
  party: number,
  agreed?: DepositRule | null,
): DepositRule | undefined => (agreed && party >= agreed.minParty ? agreed : ruleFor(rules, party))

export function amountsDue(
  rules: readonly DepositRule[],
  party: number,
  agreed?: DepositRule | null,
): { depositFils: number; noShowFeeFils: number } {
  const rule = termsFor(rules, party, agreed)
  return {
    depositFils: (rule?.depositPerGuestFils ?? 0) * party,
    noShowFeeFils: (rule?.noShowFeePerGuestFils ?? 0) * party,
  }
}

export const LONGEST_REMINDER_HOURS = 168

/** Reminders whose moment has come. One whose moment had gone when the guest was given the time is never sent. */
export function dueReminders(
  hours: readonly number[],
  startsAt: number,
  givenAt: number,
  now: number,
): number[] {
  return hours.filter((h) => {
    const moment = startsAt - h * 60 * MINUTE
    return moment <= now && moment > givenAt
  })
}
