import type { BankRow } from '@mubinflow/contracts'

export interface Mapping {
  date: number
  description: number
  reference: number
  /** One signed column, or money in and money out apart. */
  amount: number
  in: number
  out: number
}

const GUESSES: Record<keyof Mapping, RegExp> = {
  date: /date|تاريخ/i,
  description: /desc|narration|detail|particular|بيان|وصف/i,
  reference: /ref|cheque|مرجع/i,
  amount: /^amount|^مبلغ|المبلغ/i,
  in: /credit|deposit|paid in|money in|دائن|إيداع/i,
  out: /debit|withdraw|paid out|money out|مدين|سحب/i,
}

/** Picks the likely column for each field from the heading row. -1: none. */
export function guessColumns(headings: readonly string[]): Mapping {
  const find = (key: keyof Mapping) => headings.findIndex((h) => GUESSES[key].test(h.trim()))
  return {
    date: find('date'),
    description: find('description'),
    reference: find('reference'),
    amount: find('amount'),
    in: find('in'),
    out: find('out'),
  }
}

/** Banks write dates day first. Returns null for what is not a date. */
export function readDate(text: string): string | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text)
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text)
  const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : dmy ? [dmy[3], dmy[2], dmy[1]] : []
  if (!y || !m || !d) return null
  const date = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
  const parsed = new Date(`${date}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date) ? date : null
}

/** "1,234.50", "(12.00)" and "AED -5" as fils. Null for an empty or unreadable cell. */
export function readAmount(text: string): number | null {
  const clean = text.replace(/aed|[,\s]/gi, '')
  const negative = /^\(.*\)$/.test(clean) || clean.endsWith('-') || clean.startsWith('-')
  const digits = clean.replace(/[()\-+]|dr$|cr$/gi, '')
  if (!/^\d+(\.\d+)?$/.test(digits)) return null
  const fils = Math.round(Number(digits) * 100)
  return negative || /dr$/i.test(clean) ? -fils : fils
}

/** Rows that have a date and an amount. Others, such as totals, are counted as left out. */
export function bankRows(rows: readonly string[][], map: Mapping): { rows: BankRow[]; skipped: number } {
  const cell = (row: string[], i: number) => (i >= 0 ? (row[i] ?? '') : '')
  const result: BankRow[] = []
  for (const row of rows) {
    const date = readDate(cell(row, map.date))
    let amount = readAmount(cell(row, map.amount))
    if (map.amount < 0) {
      const inFils = readAmount(cell(row, map.in))
      const outFils = readAmount(cell(row, map.out))
      amount = inFils === null && outFils === null ? null : Math.abs(inFils ?? 0) - Math.abs(outFils ?? 0)
    }
    if (!date || amount === null || amount === 0) continue
    result.push({
      date,
      description: cell(row, map.description).slice(0, 500),
      reference: cell(row, map.reference).slice(0, 100) || null,
      amountFils: amount,
    })
  }
  return { rows: result, skipped: rows.length - result.length }
}
