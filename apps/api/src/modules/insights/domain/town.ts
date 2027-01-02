import { addDays } from '@mubinflow/core'
import { type DayHistory, estimate } from './forecast.ts'

/**
 * What is on in town, and what it did last time: the days of the same event before, each set beside what that day of the
 * week would have brought without it.
 */

export interface TownEvent {
  title: string
  kind: string
  from: string
  to: string
}

/** An event of another name says something only when several of its kind have been seen. */
const LEAST_OF_KIND = 3
/** One odd day must not double or empty a forecast. */
const LOWEST = -0.5
const HIGHEST = 1

export const daysOf = (event: { from: string; to: string }): string[] => {
  const out: string[] = []
  for (let day = event.from; day <= event.to && out.length < 120; day = addDays(day, 1)) out.push(day)
  return out
}

const named = (title: string) => title.trim().toLocaleLowerCase()

export const eventDays = (events: readonly TownEvent[]) => new Set(events.flatMap(daysOf))

export interface Effect {
  /** In basis points of an ordinary day. */
  liftBp: number
  /** How many earlier days it rests on. */
  days: number
  from: 'same' | 'kind'
}

/** What one earlier day brought over an ordinary one. Null without an ordinary one to compare with. */
export function ratioOf(
  day: string,
  history: ReadonlyMap<string, DayHistory>,
  events: ReadonlySet<string>,
  holidays: ReadonlySet<string>,
): number | null {
  const actual = history.get(day)
  if (!actual) return null
  const ordinary = new Map([...history].filter(([d]) => d < day && !events.has(d)))
  const usual = estimate(day, ordinary, holidays)
  return usual.basedOn > 0 && usual.salesFils > 0 ? actual.salesFils / usual.salesFils : null
}

/** The effect to expect of an event, from earlier ones of the same name, or else of the same kind. */
export function effectOf(
  event: TownEvent,
  all: readonly TownEvent[],
  history: ReadonlyMap<string, DayHistory>,
  holidays: ReadonlySet<string>,
): Effect | null {
  const taken = eventDays(all)
  const ratios = (matching: readonly TownEvent[]) =>
    matching
      .flatMap(daysOf)
      .filter((d) => d < event.from)
      .flatMap((d) => ratioOf(d, history, taken, holidays) ?? [])
  const same = ratios(all.filter((e) => named(e.title) === named(event.title)))
  const kind = same.length ? [] : ratios(all.filter((e) => e.kind === event.kind))
  const used = same.length ? same : kind.length >= LEAST_OF_KIND ? kind : []
  if (used.length === 0) return null
  const lift = used.reduce((sum, r) => sum + r, 0) / used.length - 1
  return {
    liftBp: Math.round(Math.min(HIGHEST, Math.max(LOWEST, lift)) * 10_000),
    days: used.length,
    from: same.length ? 'same' : 'kind',
  }
}

/** The effect on one day: of several events at once, the one that moves business most. */
export function liftOn(
  day: string,
  all: readonly TownEvent[],
  history: ReadonlyMap<string, DayHistory>,
  holidays: ReadonlySet<string>,
): { titles: string[]; liftBp: number | null } {
  const here = all.filter((e) => e.from <= day && day <= e.to)
  const effects = here.flatMap((e) => effectOf(e, all, history, holidays) ?? [])
  const strongest = effects.sort((a, b) => Math.abs(b.liftBp) - Math.abs(a.liftBp))[0]
  return { titles: here.map((e) => e.title), liftBp: strongest?.liftBp ?? null }
}

/** "2027-03-12" or "12/03/2027", as sheets write dates here. Null: not a date. */
export function sheetDate(text: string): string | null {
  const value = text.trim()
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value)
  const dmy = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(value)
  const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : dmy ? [dmy[3], dmy[2], dmy[1]] : []
  if (!y || !m || !d) return null
  const date = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
  const real = new Date(`${date}T00:00:00Z`)
  return !Number.isNaN(real.getTime()) && real.toISOString().startsWith(date) ? date : null
}
