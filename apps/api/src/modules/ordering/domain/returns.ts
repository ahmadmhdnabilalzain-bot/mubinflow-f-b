import type { DayPart, DishReturn, ReturnGroup } from '@mubinflow/contracts'

/** The part of the day at a venue's clock time, given as "HH:MM". */
export function dayPart(time: string): DayPart {
  const hour = Number(time.slice(0, 2))
  if (hour >= 5 && hour < 11) return 'morning'
  if (hour >= 11 && hour < 17) return 'afternoon'
  if (hour >= 17 && hour < 22) return 'evening'
  return 'night'
}

type Counted = Pick<DishReturn, 'foodCostFils' | 'lostFils'>

export function figures(rows: readonly Counted[]) {
  return {
    count: rows.length,
    foodCostFils: rows.reduce((s, r) => s + (r.foodCostFils ?? 0), 0),
    lostFils: rows.reduce((s, r) => s + r.lostFils, 0),
  }
}

export interface GroupKey {
  key: string
  name: string | null
  nameAr: string | null
}

/** This month by one thing, the dearest first, each beside how often it came back the month before. */
export function grouped<R extends Counted>(
  now: readonly R[],
  before: readonly R[],
  by: (row: R) => readonly GroupKey[],
): ReturnGroup[] {
  const groups = new Map<string, GroupKey & { rows: R[] }>()
  for (const row of now) {
    for (const of of by(row)) {
      const group = groups.get(of.key) ?? { ...of, rows: [] }
      group.rows.push(row)
      groups.set(of.key, group)
    }
  }
  return [...groups.values()]
    .map(({ rows, ...group }) => ({
      ...group,
      ...figures(rows),
      countBefore: before.filter((row) => by(row).some((of) => of.key === group.key)).length,
    }))
    .toSorted(
      (a, b) =>
        b.foodCostFils + b.lostFils - (a.foodCostFils + a.lostFils) ||
        b.count - a.count ||
        a.key.localeCompare(b.key),
    )
}
