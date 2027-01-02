import { csvCell } from '@mubinflow/core'

/** A CSV file that Excel reads correctly in Arabic too: UTF-8 with a mark at the front. */
export function toCsv(rows: readonly (readonly (string | number | null)[])[]): string {
  return `\uFEFF${rows.map((row) => row.map((value) => csvCell(value)).join(',')).join('\r\n')}\r\n`
}

export function saveCsv(name: string, rows: readonly (readonly (string | number | null)[])[]): void {
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${name}.csv`
  link.click()
  URL.revokeObjectURL(url)
}
