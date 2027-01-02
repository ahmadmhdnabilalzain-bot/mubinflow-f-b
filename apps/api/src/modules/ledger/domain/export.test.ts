import { readFileSync } from 'node:fs'
import path from 'node:path'
import { EXPORT_FORMATS } from '@mubinflow/contracts'
import { describe, expect, it } from 'vitest'
import { type ExportLine, exportCsv } from './export.ts'

const line = (
  entry: string,
  date: string,
  code: string,
  account: string,
  debit: number,
  credit: number,
): ExportLine => ({
  entry,
  date,
  code,
  account,
  description: entry === 'J1' ? 'sale - B1-000001' : 'expense - Gas, March',
  debitFils: debit,
  creditFils: credit,
})

/** A sale with VAT and an expense: two entries, each of which balances. */
const journal = [
  line('J1', '2027-03-05', '1100', 'Cash', 10_500, 0),
  line('J1', '2027-03-05', '4000', 'Food sales', 0, 10_000),
  line('J1', '2027-03-05', '2200', 'VAT on sales', 0, 500),
  line('J2', '2027-03-31', '6400', 'Utilities', 125_050, 0),
  line('J2', '2027-03-31', '1100', 'Cash', 0, 125_050),
]

const sample = (format: string) =>
  readFileSync(path.join(import.meta.dirname, 'export-samples', `${format}.csv`), 'utf8').trimEnd()

describe('journal files for accounting programs', () => {
  it.each(EXPORT_FORMATS)('writes %s as its sample file', (format) => {
    expect(exportCsv(format, journal).replaceAll('\r\n', '\n')).toBe(sample(format))
  })
})
