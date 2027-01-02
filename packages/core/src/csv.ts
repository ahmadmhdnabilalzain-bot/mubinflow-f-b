/**
 * Lines of the CSV files handed to accountants and auditors. Names, notes and bill numbers are typed by people, some of
 * them guests and suppliers, and a spreadsheet program runs a cell that starts like a formula.
 */

/** A number, or a phone number written with its country code: nothing a program can run. */
const NUMBER = /^[+-]?\d+(\.\d+)?$/
const STARTS_LIKE_FORMULA = /^\s*[=+\-@＝＋－＠]|^[\t\r\n]/
/** Quoted for a comma, and for a semicolon because Excel splits on it where the comma marks decimals. */
const NEEDS_QUOTES = /[",;\t\r\n]/

export function csvCell(value: unknown): string {
  const text = String(value ?? '')
  const safe = STARTS_LIKE_FORMULA.test(text) && !NUMBER.test(text) ? `'${text}` : text
  return NEEDS_QUOTES.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

export const csvRow = (values: readonly unknown[]) => values.map(csvCell).join(',')
