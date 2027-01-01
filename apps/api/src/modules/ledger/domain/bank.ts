import { daysBetween } from '@mubinflow/core'

export interface StatementRow {
  date: string
  description: string
  reference?: string | null | undefined
  amountFils: number
}

/** The same line imported again has the same fingerprint. Equal lines in one file are counted. */
export function fingerprints(rows: readonly StatementRow[]): string[] {
  const seen = new Map<string, number>()
  return rows.map((r) => {
    const key = [r.date, r.amountFils, r.description.trim(), r.reference?.trim() ?? ''].join('|')
    const n = (seen.get(key) ?? 0) + 1
    seen.set(key, n)
    return `${key}|${n}`
  })
}

/** How far a book date may be from the bank's date. Cards and transfers arrive a few days late. */
export const MATCH_DAYS = 7

/** Same amount, close in date, the nearest first. A reference found in the text counts for more. */
export function suggest<T extends { date: string; amountFils: number; hint?: string | null }>(
  line: StatementRow,
  candidates: readonly T[],
): T[] {
  const text = `${line.description} ${line.reference ?? ''}`.toLowerCase()
  const score = (c: T) =>
    Math.abs(daysBetween(c.date, line.date)) - (c.hint && text.includes(c.hint.toLowerCase()) ? 100 : 0)
  return candidates
    .filter((c) => c.amountFils === line.amountFils && Math.abs(daysBetween(c.date, line.date)) <= MATCH_DAYS)
    .sort((a, b) => score(a) - score(b))
    .slice(0, 3)
}
