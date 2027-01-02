/**
 * Options inside options: an option may ask one more question, such as the dressing of whoever takes the salad. One
 * level deep. Shared, so that the server and every screen ask the same questions.
 */
interface Group<G> {
  id: string
  options: readonly { id: string; followUp?: G | undefined }[]
}

interface Askable<G> {
  id: string
  max: number
  options: readonly { id: string; isDefault: boolean; soldOut: boolean; followUp?: G | undefined }[]
}

const unique = <G extends { id: string }>(groups: readonly G[]): G[] => [
  ...new Map(groups.map((g) => [g.id, g])).values(),
]

/** The groups asked right now: the dish's own, and those of the options chosen in them. */
export function activeGroups<G extends Group<G>>(groups: readonly G[], chosen: ReadonlySet<string>): G[] {
  return unique(
    groups.flatMap((g) => [
      g,
      ...g.options.flatMap((o) => (chosen.has(o.id) && o.followUp ? [o.followUp] : [])),
    ]),
  )
}

/** Every group that can be asked, for looking up an option by its id. */
export function allGroups<G extends Group<G>>(groups: readonly G[]): G[] {
  return unique(groups.flatMap((g) => [g, ...g.options.flatMap((o) => o.followUp ?? [])]))
}

/**
 * A guest's heat, kept as the place of the choice they took in a "how spicy" group, lowest first. A group with fewer
 * steps gives its hottest; one whose step is sold out gives the next milder one.
 */
export function spiceChoice<O extends { id: string; soldOut: boolean }>(
  options: readonly O[],
  level: number,
): O | null {
  const upTo = options.slice(0, Math.max(0, level) + 1)
  return upTo.reverse().find((o) => !o.soldOut) ?? null
}

/** What the menu picks in a group by itself. */
export const defaultsOfGroup = <G extends Askable<G>>(group: G): { optionId: string; qty: number }[] =>
  group.options
    .filter((o) => o.isDefault && !o.soldOut)
    .slice(0, group.max)
    .map((o) => ({ optionId: o.id, qty: 1 }))

/**
 * The choices after a change: answers to questions no longer asked are dropped, and a question asked for the first
 * time starts with its usual answer. Without `before`, the dish's own groups count as new as well.
 */
export function settleChoices<G extends Askable<G>, C extends { optionId: string; qty: number }>(
  groups: readonly G[],
  before: readonly C[] | null,
  after: readonly C[],
): (C | { optionId: string; qty: number })[] {
  const ids = (list: readonly C[]) => new Set(list.map((c) => c.optionId))
  const asked = new Set(before ? activeGroups(groups, ids(before)).map((g) => g.id) : [])
  let chosen: (C | { optionId: string; qty: number })[] = [...after]
  // Twice, as the second round asks what the usual answers of the first one bring.
  for (let round = 0; round < 2; round++) {
    const active = activeGroups(groups, new Set(chosen.map((c) => c.optionId)))
    const known = new Set(active.flatMap((g) => g.options.map((o) => o.id)))
    chosen = chosen.filter((c) => known.has(c.optionId))
    for (const group of active) {
      if (asked.has(group.id)) continue
      asked.add(group.id)
      if (!chosen.some((c) => group.options.some((o) => o.id === c.optionId))) {
        chosen.push(...defaultsOfGroup(group))
      }
    }
  }
  return chosen
}
