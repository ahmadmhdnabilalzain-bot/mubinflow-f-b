/** Which few things are worth an owner's time this morning: the ones with the most dirhams behind them. */

/** Under this a thing is not worth an owner's attention. */
export const LEAST_FILS = 500
export const SHOWN_THINGS = 3

export interface Candidate {
  key: string
  worthFils: number
}

/** Largest first, without what was put off for today. The key settles a tie, so the order does not jump about. */
export function topThings<T extends Candidate>(
  candidates: readonly T[],
  putOff: ReadonlySet<string>,
): { things: T[]; more: number } {
  const worth = candidates
    .filter((c) => c.worthFils >= LEAST_FILS && !putOff.has(c.key))
    .sort((a, b) => b.worthFils - a.worthFils || a.key.localeCompare(b.key))
  return { things: worth.slice(0, SHOWN_THINGS), more: Math.max(0, worth.length - SHOWN_THINGS) }
}
