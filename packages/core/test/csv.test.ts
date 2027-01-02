import { describe, expect, it } from 'vitest'
import { csvRow } from '../src/csv.ts'

describe('a line of a spreadsheet file', () => {
  it('keeps typed text from being run as a formula', () => {
    for (const attack of ['=1+1', '+1+1', '-2+3+cmd', '@SUM(A1)', '\t=1', '\r=1', ' =1', '＝1+1']) {
      expect(csvRow([attack]).replace(/^"/, '')).toMatch(/^'/)
    }
  })

  it('leaves numbers as numbers', () => {
    expect(csvRow([-12.5, '-12.50', '0501234567', '+971501234567'])).toBe(
      '-12.5,-12.50,0501234567,+971501234567',
    )
  })

  it('keeps a value in its own cell, whatever separator the program uses', () => {
    expect(csvRow(['a,b', 'x;=HYPERLINK("u")', 'two\rlines', 'say "hi"'])).toBe(
      '"a,b","x;=HYPERLINK(""u"")","two\rlines","say ""hi"""',
    )
  })
})
