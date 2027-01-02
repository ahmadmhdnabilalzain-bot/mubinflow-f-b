/**
 * A day on the old till against the same day here, dish by dish. Dishes are matched by name, in either language,
 * or by what a person once said an old name stands for. Nothing is guessed: a name without a match stands alone on
 * its own side.
 */

export interface OldLine {
  name: string
  qtyMilli: number
  amountFils: number | null
}

export interface NewLine {
  name: string
  nameAr: string | null
  qtyMilli: number
  amountFils: number
}

export interface ItemDifference {
  name: string
  nameAr: string | null
  /** The names the old till used for it. */
  oldNames: string[]
  oldQtyMilli: number
  newQtyMilli: number
  /** Null when the old till's file had no amounts, or it was not sold there. */
  oldFils: number | null
  newFils: number
}

export const sameName = (name: string) => name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()

export const differs = (d: ItemDifference) =>
  d.oldQtyMilli !== d.newQtyMilli || (d.oldFils !== null && d.oldFils !== d.newFils)

/** `pairs`: old name to our name, both through sameName. Differences first, the largest amounts on top. */
export function compareItems(
  old: readonly OldLine[],
  sold: readonly NewLine[],
  pairs: ReadonlyMap<string, string>,
): ItemDifference[] {
  const rows = new Map<string, ItemDifference>()
  const byAnyName = new Map<string, ItemDifference>()
  const row = (name: string, nameAr: string | null) => {
    const key = sameName(name)
    let found = rows.get(key)
    if (!found) {
      found = { name, nameAr, oldNames: [], oldQtyMilli: 0, newQtyMilli: 0, oldFils: null, newFils: 0 }
      rows.set(key, found)
      byAnyName.set(key, found)
    }
    if (nameAr) byAnyName.set(sameName(nameAr), found)
    return found
  }
  for (const line of sold) {
    const into = row(line.name, line.nameAr)
    into.newQtyMilli += line.qtyMilli
    into.newFils += line.amountFils
  }
  for (const line of old) {
    const key = sameName(line.name)
    const paired = pairs.get(key)
    const into = byAnyName.get(paired ?? key) ?? row(line.name, null)
    if (!into.oldNames.includes(line.name)) into.oldNames.push(line.name)
    into.oldQtyMilli += line.qtyMilli
    if (line.amountFils !== null) into.oldFils = (into.oldFils ?? 0) + line.amountFils
  }
  const weight = (d: ItemDifference) => Math.abs(d.newFils - (d.oldFils ?? 0))
  return [...rows.values()]
    .filter((d) => d.oldQtyMilli !== 0 || d.newQtyMilli !== 0 || d.newFils !== 0 || d.oldFils !== null)
    .sort(
      (a, b) =>
        Number(differs(b)) - Number(differs(a)) || weight(b) - weight(a) || a.name.localeCompare(b.name),
    )
}
