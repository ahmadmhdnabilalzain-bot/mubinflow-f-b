import type { ExportFormat } from '@mubinflow/contracts'
import { csvRow, formatAed } from '@mubinflow/core'

export interface ExportLine {
  entry: string
  date: string
  code: string
  account: string
  description: string
  debitFils: number
  creditFils: number
}

const dmy = (date: string) => date.split('-').reverse().join('/')
const amount = (fils: number) => (fils === 0 ? '' : formatAed(fils))

/** Column names each program's journal import expects. Accounts are matched by code or name there. */
type Column = [string, (l: ExportLine, first: boolean) => string]

const FORMATS: Record<ExportFormat, Column[]> = {
  general: [
    ['Entry', (l) => l.entry],
    ['Date', (l) => l.date],
    ['Account code', (l) => l.code],
    ['Account', (l) => l.account],
    ['Description', (l) => l.description],
    ['Debit', (l) => amount(l.debitFils)],
    ['Credit', (l) => amount(l.creditFils)],
  ],
  xero: [
    ['*Narration', (l) => `${l.entry} ${l.description}`],
    ['*Date', (l) => dmy(l.date)],
    ['Description', (l) => l.description],
    ['*AccountCode', (l) => l.code],
    ['*TaxRate', () => 'No VAT'],
    ['*Amount', (l) => formatAed(l.debitFils - l.creditFils)],
  ],
  quickbooks: [
    ['Journal No', (l) => l.entry],
    ['Journal Date', (l) => dmy(l.date)],
    ['Account Name', (l) => l.account],
    ['Debits', (l) => amount(l.debitFils)],
    ['Credits', (l) => amount(l.creditFils)],
    ['Description', (l) => l.description],
  ],
  zoho: [
    ['Journal Date', (l) => l.date],
    ['Reference Number', (l) => l.entry],
    ['Notes', (l) => l.description],
    ['Account', (l) => l.account],
    ['Debit', (l) => amount(l.debitFils)],
    ['Credit', (l) => amount(l.creditFils)],
  ],
  tally: [
    ['Voucher Date', (l) => dmy(l.date)],
    ['Voucher Type Name', () => 'Journal'],
    ['Voucher Number', (l) => l.entry],
    ['Ledger Name', (l) => l.account],
    ['Ledger Amount', (l) => formatAed(l.debitFils + l.creditFils)],
    ['Ledger Amount Dr/Cr', (l) => (l.debitFils ? 'Dr' : 'Cr')],
    ['Voucher Narration', (l) => l.description],
  ],
  // Odoo reads a row with a date or a reference as a new entry: the later lines of one leave both empty.
  odoo: [
    ['ref', (l, first) => (first ? l.entry : '')],
    ['date', (l, first) => (first ? l.date : '')],
    ['line_ids/account_id', (l) => l.code],
    ['line_ids/name', (l) => l.description],
    ['line_ids/debit', (l) => formatAed(l.debitFils)],
    ['line_ids/credit', (l) => formatAed(l.creditFils)],
  ],
}

export function exportCsv(format: ExportFormat, lines: readonly ExportLine[]): string {
  const columns = FORMATS[format]
  return [
    csvRow(columns.map(([name]) => name)),
    ...lines.map((l, i) => csvRow(columns.map(([, value]) => value(l, lines[i - 1]?.entry !== l.entry)))),
  ].join('\r\n')
}
