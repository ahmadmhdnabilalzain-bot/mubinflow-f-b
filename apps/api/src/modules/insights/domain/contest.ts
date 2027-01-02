/** Places in a contest: the highest figure first, and equal figures share a place. */
export function standings<T extends { score: number; name: string }>(
  entries: readonly T[],
): (T & { place: number })[] {
  const ordered = entries
    .filter((e) => e.score > 0)
    .toSorted((a, b) => b.score - a.score || a.name.localeCompare(b.name))
  let place = 0
  return ordered.map((entry, i) => {
    if (i === 0 || entry.score < (ordered[i - 1] as T).score) place = i + 1
    return { ...entry, place }
  })
}

export const contestState = (
  today: string,
  startsOn: string,
  endsOn: string,
): 'coming' | 'running' | 'over' => (today < startsOn ? 'coming' : today > endsOn ? 'over' : 'running')
