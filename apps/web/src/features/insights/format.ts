import type { InsightColumn, InsightRow } from '@mubinflow/contracts'
import { useReasonName } from '@/entities/order'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'

/** Change in basis points from what it was. Null when there is nothing to set it beside. */
export const changeBp = (now: number, before: number): number | null =>
  before === 0 ? null : Math.round(((now - before) * 10_000) / Math.abs(before))

/** Reads the cells of a report into words and figures, the same on screen, in Excel and in a CSV file. */
export function useReportText() {
  const t = useT('insights')
  const format = useFormat()
  const localName = useLocalName()
  const reasonName = useReasonName()

  const title = (key: string) => t(`col.${key}`)
  const code = (value: string) => t(`code.${value}`)
  const rowName = (report: string, row: InsightRow): string => {
    if (row.code) return code(row.code)
    if (
      (report === 'days' ||
        report === 'prime' ||
        (report === 'custom' && /^\d{4}-\d{2}-\d{2}$/.test(row.name ?? ''))) &&
      row.name
    )
      return format.date(row.name)
    return row.name ? localName({ name: row.name, nameAr: row.nameAr }) : t('code.unnamed')
  }
  const cell = (column: InsightColumn, value: number | string | null): string => {
    if (value === null || value === '') return '–'
    if (typeof value === 'string') {
      if (column.key === 'made' || column.key === 'after_bill') return code(value)
      if (column.key === 'reason') return reasonName(value)
      return column.kind === 'time' ? format.dateTime(value) : value
    }
    if (column.kind === 'money') return format.amount(value)
    if (column.kind === 'percent') return format.percent(value)
    if (column.kind === 'qty') return format.number(value / 1000)
    return format.number(value)
  }
  /** For spreadsheets: numbers stay numbers, money in dirhams. */
  const raw = (column: InsightColumn, value: number | string | null): string | number | null => {
    if (value === null || value === '') return null
    // A moment stays as the server sent it, so that the file gets a real date.
    if (typeof value === 'string') return column.kind === 'time' ? value : cell(column, value)
    if (column.kind === 'money') return value
    if (column.kind === 'percent') return value / 100
    if (column.kind === 'qty') return value / 1000
    return value
  }
  return { title, code, rowName, cell, raw }
}
