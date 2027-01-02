/** Where a picked-up shift would land: a row is a person (or the open shifts), a column is a day. */
export interface Spot {
  row: number
  column: number
}

/** The next spot for an arrow key. In a right-to-left screen the week runs to the left. */
export function nextSpot(from: Spot, key: string, rows: number, columns: number, rtl: boolean): Spot {
  const forward = rtl ? 'ArrowLeft' : 'ArrowRight'
  const back = rtl ? 'ArrowRight' : 'ArrowLeft'
  const clamp = (value: number, size: number) => Math.min(size - 1, Math.max(0, value))
  if (key === 'ArrowDown') return { ...from, row: clamp(from.row + 1, rows) }
  if (key === 'ArrowUp') return { ...from, row: clamp(from.row - 1, rows) }
  if (key === forward) return { ...from, column: clamp(from.column + 1, columns) }
  if (key === back) return { ...from, column: clamp(from.column - 1, columns) }
  return from
}
