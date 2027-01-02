import { csvCell } from '@mubinflow/core'

/** One value as a spreadsheet cell. */
export function cell(value: unknown): string {
  if (value === null || value === undefined) return ''
  return csvCell(typeof value === 'object' ? JSON.stringify(value) : value)
}

/** With a byte order mark, so that Excel reads Arabic correctly. */
export function csv(columns: string[], rows: Record<string, unknown>[]): string {
  const lines = [columns.join(','), ...rows.map((row) => columns.map((c) => cell(row[c])).join(','))]
  return `\ufeff${lines.join('\r\n')}\r\n`
}
