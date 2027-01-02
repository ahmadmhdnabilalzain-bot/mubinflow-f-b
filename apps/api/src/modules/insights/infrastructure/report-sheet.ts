import type { InsightReport, InsightRow } from '@mubinflow/contracts'
import { UAE_OFFSET_MINUTES } from '@mubinflow/core'
import ar from '../../../../../web/src/shared/i18n/locales/insights/ar.json' with { type: 'json' }
import en from '../../../../../web/src/shared/i18n/locales/insights/en.json' with { type: 'json' }
import { writeXlsx, type XlsxCell } from './xlsx.ts'

/** A report as a spreadsheet, in the words of the screens: the same text files, so both say the same. */
export function reportSheet(report: InsightReport, language: 'en' | 'ar'): { title: string; data: Buffer } {
  const words: Record<string, string> = language === 'ar' ? ar : en
  const word = (key: string) => words[key] ?? key
  const title = word(`report.${report.report}`)
  const named = (row: InsightRow) =>
    row.code
      ? word(`code.${row.code}`)
      : (((language === 'ar' && row.nameAr) || row.name) ?? word('code.unnamed'))
  const localTime = (iso: string) =>
    new Date(Date.parse(iso) + UAE_OFFSET_MINUTES * 60_000).toISOString().slice(0, 16).replace('T', ' ')
  const cell = (index: number, value: number | string | null): XlsxCell => {
    const column = report.columns[index]
    if (value === null || value === '' || !column) return null
    if (typeof value === 'string') {
      if (column.kind === 'time') return { text: localTime(value) }
      return { text: column.key === 'made' || column.key === 'after_bill' ? word(`code.${value}`) : value }
    }
    if (column.kind === 'money') return { number: value / 100, as: 'money' }
    if (column.kind === 'percent') return { number: value / 10_000, as: 'percent' }
    return { number: column.kind === 'qty' ? value / 1000 : value, as: 'plain' }
  }
  const head = [
    title,
    ...report.columns.map((c) =>
      c.kind === 'money'
        ? word('report.in_aed').replace('{column}', word(`col.${c.key}`))
        : word(`col.${c.key}`),
    ),
  ]
  const rows = report.rows.map((row) => [{ text: named(row) }, ...row.values.map((v, i) => cell(i, v))])
  rows.push([{ text: word('report.total') }, ...report.totals.map((v, i) => cell(i, v))])
  return { title, data: writeXlsx({ sheet: title, head, rows, rightToLeft: language === 'ar' }) }
}
