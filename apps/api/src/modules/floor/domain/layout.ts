import type { Placement, TableKind } from '@mubinflow/contracts'

const GAP = 60
const PER_ROW = 6

/** A sensible first size and shape for a table of this kind and size. Centimetres. */
export function defaultShape(kind: TableKind, seats: number): Pick<Placement, 'width' | 'height' | 'shape'> {
  if (kind === 'bar_seat') return { width: 50, height: 50, shape: 'round' }
  if (kind === 'sunbed') return { width: 80, height: 190, shape: 'rectangle' }
  if (kind === 'room') return { width: 300, height: 250, shape: 'rectangle' }
  if (seats <= 2) return { width: 70, height: 70, shape: 'square' }
  if (seats <= 4) return { width: 90, height: 90, shape: 'square' }
  if (seats <= 8) return { width: 180, height: 90, shape: 'rectangle' }
  return { width: 260, height: 100, shape: 'rectangle' }
}

/** Places new tables in tidy rows below what is already there, so nothing lands on top of another. */
export function placeInRows(
  existing: Pick<Placement, 'y' | 'height'>[],
  sizes: Pick<Placement, 'width' | 'height'>[],
): { x: number; y: number }[] {
  let x = GAP
  let y = existing.reduce((low, t) => Math.max(low, t.y + t.height), 0) + GAP
  let rowHeight = 0
  return sizes.map((size, i) => {
    if (i > 0 && i % PER_ROW === 0) {
      x = GAP
      y += rowHeight + GAP
      rowHeight = 0
    }
    const at = { x, y }
    x += size.width + GAP
    rowHeight = Math.max(rowHeight, size.height)
    return at
  })
}

const PREFIX: Record<TableKind, string> = { table: '', bar_seat: 'B', vip: 'V', sunbed: 'S', room: 'R' }

/** The next free names: 1, 2, 3 for tables, B1 for bar seats and so on. */
export function nextNames(used: readonly string[], kind: TableKind, count: number): string[] {
  const prefix = PREFIX[kind]
  const pattern = new RegExp(`^${prefix}(\\d+)$`)
  let n = used.reduce((max, name) => Math.max(max, Number(pattern.exec(name)?.[1] ?? 0)), 0)
  return Array.from({ length: count }, () => {
    n += 1
    return `${prefix}${n}`
  })
}
