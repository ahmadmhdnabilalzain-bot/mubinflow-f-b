/** What a known guest usually has, worked out from their past visits. Needs no database. */

export interface PastLine {
  menuItemId: string
  qty: number
  options: { optionId: string; qty: number }[]
  choices: { stepId: string; menuItemId: string; options: { optionId: string; qty: number }[] }[]
}

/** One visit, newest first in the list given to usualOf. */
export type PastVisit = readonly PastLine[]

export interface Usual {
  /** usual: they have it most times. last: too little to go by, so what they had last time. */
  kind: 'usual' | 'last'
  lines: PastLine[]
}

/** How many visits in how many made a dish "the usual". */
const OFTEN = 0.5
const FAVOURITES = 3

const visitsWith = (visits: readonly PastVisit[]) => {
  const count = new Map<string, number>()
  for (const visit of visits) {
    for (const id of new Set(visit.map((l) => l.menuItemId))) count.set(id, (count.get(id) ?? 0) + 1)
  }
  return count
}

export function usualOf(visits: readonly PastVisit[]): { usual: Usual | null; liked: string[] } {
  const count = visitsWith(visits)
  // The way they had it the last time.
  const latest = new Map<string, PastLine>()
  for (const visit of visits) {
    for (const line of visit) if (!latest.has(line.menuItemId)) latest.set(line.menuItemId, line)
  }
  const needed = Math.max(2, Math.ceil(visits.length * OFTEN))
  const often = [...latest.values()].filter((l) => (count.get(l.menuItemId) ?? 0) >= needed)
  const usual: Usual | null = often.length
    ? { kind: 'usual', lines: often }
    : visits[0]?.length
      ? { kind: 'last', lines: [...visits[0]] }
      : null
  const inUsual = new Set(usual?.lines.map((l) => l.menuItemId))
  const liked = [...count]
    .filter(([id, n]) => n >= 2 && !inUsual.has(id))
    .sort((a, b) => b[1] - a[1])
    .slice(0, FAVOURITES)
    .map(([id]) => id)
  return { usual, liked }
}
