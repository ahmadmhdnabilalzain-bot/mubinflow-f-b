import { describe, expect, it } from 'vitest'
import { compareItems, differs, sameName } from './old-till-compare.ts'

const sold = (name: string, qty: number, fils: number, nameAr: string | null = null) => ({
  name,
  nameAr,
  qtyMilli: qty * 1000,
  amountFils: fils,
})
const old = (name: string, qty: number, fils: number | null) => ({
  name,
  qtyMilli: qty * 1000,
  amountFils: fils,
})

describe('a day on the old till against the same day here', () => {
  it('matches by name in either language, whatever the spacing and capitals', () => {
    const rows = compareItems(
      [old('  KARAK   tea', 3, 900), old('حمص', 1, 2000)],
      [sold('Karak tea', 3, 900), sold('Hummus', 1, 2000, 'حمص')],
      new Map(),
    )
    expect(rows.map(differs)).toEqual([false, false])
  })

  it('keeps a name with no match on its own side, differences first', () => {
    const rows = compareItems(
      [old('Tea', 2, 600), old('Chai Karak', 1, 300)],
      [sold('Tea', 2, 600), sold('Karak', 1, 300)],
      new Map(),
    )
    expect(rows.map((r) => [r.name, r.oldQtyMilli, r.newQtyMilli])).toEqual([
      ['Chai Karak', 1000, 0],
      ['Karak', 0, 1000],
      ['Tea', 2000, 2000],
    ])
  })

  it('adds up old names a person has paired with one dish', () => {
    const rows = compareItems(
      [old('Chai Karak', 1, 300), old('Karak', 1, 300)],
      [sold('Karak', 2, 600)],
      new Map([[sameName('Chai Karak'), sameName('Karak')]]),
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ oldQtyMilli: 2000, oldFils: 600, oldNames: ['Chai Karak', 'Karak'] })
    expect(differs(rows[0] as (typeof rows)[number])).toBe(false)
  })

  it('compares only quantities when the file has no amounts', () => {
    const [row] = compareItems([old('Tea', 2, null)], [sold('Tea', 2, 600)], new Map())
    expect(differs(row as NonNullable<typeof row>)).toBe(false)
  })
})
