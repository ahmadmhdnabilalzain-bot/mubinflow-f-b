import { addDays, daysBetween } from '@mubinflow/core'

/**
 * Every regular has their own rhythm. The usual gap is the middle one of their recent gaps, so one odd gap
 * (a holiday, an illness) does not move it. They are missed when the silence is clearly longer than usual.
 */
export interface RhythmRules {
  minVisits: number
  maxUsualGapDays: number
  factorPercent: number
  minExtraDays: number
}

export interface Pause {
  from: string
  to: string
}

const RECENT_GAPS = 12

/** Days from one date to another, leaving out days inside a pause such as the summer break. */
export function openDays(from: string, to: string, pauses: readonly Pause[]): number {
  let total = daysBetween(from, to)
  if (total <= 0) return 0
  const first = addDays(from, 1)
  const merged: Pause[] = []
  for (const p of [...pauses].sort((a, b) => a.from.localeCompare(b.from))) {
    const last = merged.at(-1)
    if (last && p.from <= addDays(last.to, 1)) {
      if (p.to > last.to) last.to = p.to
    } else merged.push({ ...p })
  }
  for (const p of merged) {
    // biome-ignore lint/complexity/useMathMinMax: these are dates as text, which Math.max would break
    const start = p.from > first ? p.from : first
    const end = p.to < to ? p.to : to
    if (start <= end) total -= daysBetween(start, end) + 1
  }
  return total
}

/** The summer break of each year between two dates. MM-DD; an end before the start crosses the new year. */
export function yearlyPauses(from: string, to: string, startMd: string, endMd: string): Pause[] {
  const pauses: Pause[] = []
  for (let year = Number(from.slice(0, 4)) - 1; year <= Number(to.slice(0, 4)); year++) {
    const endYear = endMd < startMd ? year + 1 : year
    pauses.push({ from: `${year}-${startMd}`, to: `${endYear}-${endMd}` })
  }
  return pauses
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  const high = sorted[middle] ?? 0
  return sorted.length % 2 ? high : ((sorted[middle - 1] ?? 0) + high) / 2
}

export interface Rhythm {
  usualDays: number
  /** Silence in days after which they are missed. */
  limitDays: number
}

/** Null when there are too few visits, or they come too rarely to be called a regular. */
export function rhythmOf(
  visitDays: readonly string[],
  rules: RhythmRules,
  pauses: readonly Pause[] = [],
): Rhythm | null {
  const days = [...new Set(visitDays)].sort()
  if (days.length < rules.minVisits) return null
  const gaps = days
    .slice(1)
    .map((day, i) => Math.max(1, openDays(days[i] ?? day, day, pauses)))
    .slice(-RECENT_GAPS)
  const usual = median(gaps)
  if (usual > rules.maxUsualGapDays) return null
  // Someone irregular is given the room of their second longest gap; the longest may be the odd one.
  const roomy = [...gaps].sort((a, b) => b - a)[1] ?? usual
  return {
    usualDays: Math.max(1, Math.round(usual)),
    limitDays: Math.round(Math.max((usual * rules.factorPercent) / 100, usual + rules.minExtraDays, roomy)),
  }
}

export interface Silence extends Rhythm {
  lastVisit: string
  daysSince: number
}

/** The guest's silence, when it is clearly longer than usual. */
export function silenceOf(
  visitDays: readonly string[],
  today: string,
  rules: RhythmRules,
  pauses: readonly Pause[] = [],
): Silence | null {
  const rhythm = rhythmOf(visitDays, rules, pauses)
  const lastVisit = [...visitDays].sort().at(-1)
  if (!rhythm || !lastVisit) return null
  if (openDays(lastVisit, today, pauses) <= rhythm.limitDays) return null
  return { ...rhythm, lastVisit, daysSince: daysBetween(lastVisit, today) }
}

export type Suggestion = 'apologise' | 'call' | 'message' | 'greet'

/** What to do about a missing regular. Offers and calls to sell something need their consent. */
export function suggestFor(guest: {
  unhappy: boolean
  vip: boolean
  bigSpender: boolean
  mayCall: boolean
  mayMessage: boolean
}): Suggestion {
  if (guest.unhappy) return 'apologise'
  if ((guest.vip || guest.bigSpender) && guest.mayCall) return 'call'
  if (guest.mayMessage) return 'message'
  return 'greet'
}
