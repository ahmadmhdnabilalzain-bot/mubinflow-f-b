import type { OldTillItem } from '@mubinflow/contracts'
import { plainDecimal } from '@mubinflow/core'

/** The three columns of an old till's report of what it sold, guessed from its headings and changeable. */
export const REPORT_COLUMNS = ['name', 'quantity', 'amount'] as const
export type ReportColumn = (typeof REPORT_COLUMNS)[number]
export type ReportMatches = Partial<Record<ReportColumn, number>>

const HEADINGS: Record<ReportColumn, string[]> = {
  name: ['item', 'item name', 'product', 'product name', 'name', 'menu item', 'الصنف', 'اسم الصنف', 'الاسم'],
  quantity: [
    'qty',
    'quantity',
    'items sold',
    'qty sold',
    'quantity sold',
    'sold',
    'count',
    'الكمية',
    'العدد',
  ],
  amount: ['total', 'amount', 'gross sales', 'net sales', 'sales', 'total sales', 'المبلغ', 'الإجمالي'],
}

export function guessReport(headings: readonly string[]): ReportMatches {
  const names = headings.map((h) => h.trim().toLowerCase().replace(/\s+/g, ' '))
  const matches: ReportMatches = {}
  for (const column of REPORT_COLUMNS) {
    // The order of the words above is the order of preference.
    const at = HEADINGS[column].map((word) => names.indexOf(word)).find((i) => i >= 0)
    if (at !== undefined) matches[column] = at
  }
  return matches
}

const scaled = (text: string, by: number) => {
  const plain = plainDecimal(text.replace(/aed|د\.إ\.?/i, '').trim())
  return plain === null ? null : Math.round(Number(plain) * by)
}

/** The lines of the file. `unread` are the row numbers, from 2, whose figures could not be read. */
export function readReport(rows: readonly string[][], matches: ReportMatches) {
  const items: OldTillItem[] = []
  const unread: number[] = []
  const cell = (row: string[], column: ReportColumn) => row[matches[column] ?? -1]?.trim() ?? ''
  rows.forEach((row, i) => {
    const name = cell(row, 'name')
    const quantity = cell(row, 'quantity')
    // A line of totals or an empty one has no name or no quantity.
    if (!name || !quantity) return
    const qtyMilli = scaled(quantity, 1000)
    const amount = cell(row, 'amount')
    const amountFils = amount ? scaled(amount, 100) : null
    if (qtyMilli === null || (amount && amountFils === null)) unread.push(i + 2)
    else items.push({ name, qtyMilli, amountFils })
  })
  return { items, unread }
}
