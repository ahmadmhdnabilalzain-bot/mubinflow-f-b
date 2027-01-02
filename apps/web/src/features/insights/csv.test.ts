import { describe, expect, it } from 'vitest'
import { toCsv } from './csv.ts'

describe('csv', () => {
  it('quotes what needs quoting and never starts a formula', () => {
    expect(
      toCsv([
        ['Dish', 'Net'],
        ['Fish, "fried"', 12.5],
        ['=HYPERLINK("x")', -3],
      ]),
    ).toBe('\uFEFFDish,Net\r\n"Fish, ""fried""",12.5\r\n"\'=HYPERLINK(""x"")",-3\r\n')
  })
})
