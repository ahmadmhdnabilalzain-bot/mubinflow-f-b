import { daysBetween } from '@mubinflow/core'

export interface OpenItem {
  dueDate: string
  openFils: number
}

export interface Age {
  notDueFils: number
  days30Fils: number
  days60Fils: number
  days90Fils: number
  olderFils: number
}

/** How long past their due date the unpaid invoices are. Money an account is owed back is not a debt. */
export function ageOf(items: readonly OpenItem[], today: string): Age {
  const age: Age = { notDueFils: 0, days30Fils: 0, days60Fils: 0, days90Fils: 0, olderFils: 0 }
  for (const item of items) {
    if (item.openFils <= 0) continue
    const late = item.dueDate < today ? daysBetween(item.dueDate, today) : 0
    const bucket =
      late === 0
        ? 'notDueFils'
        : late <= 30
          ? 'days30Fils'
          : late <= 60
            ? 'days60Fils'
            : late <= 90
              ? 'days90Fils'
              : 'olderFils'
    age[bucket] += item.openFils
  }
  return age
}

export const overdueOf = (age: Age) => age.days30Fils + age.days60Fils + age.days90Fils + age.olderFils

/** Shares an amount over unpaid items, oldest due first. */
export function oldestFirst<T extends OpenItem>(
  items: readonly T[],
  amountFils: number,
): { item: T; fils: number }[] {
  let left = amountFils
  const out: { item: T; fils: number }[] = []
  for (const item of [...items].sort((a, b) => a.dueDate.localeCompare(b.dueDate))) {
    const fils = Math.min(left, item.openFils)
    if (fils <= 0) continue
    out.push({ item, fils })
    left -= fils
  }
  return out
}
