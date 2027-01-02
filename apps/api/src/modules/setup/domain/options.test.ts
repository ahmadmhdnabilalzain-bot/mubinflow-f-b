import { describe, expect, it } from 'vitest'
import { readGroups, readOptions } from './options.ts'

describe('sizes and extras written in one cell', () => {
  it('reads prices in the ways people write them, in both languages', () => {
    expect(readOptions('Extra cheese +4, Avocado: 6.50 | No onion')).toEqual([
      { name: 'Extra cheese', fils: 400 },
      { name: 'Avocado', fils: 650 },
      { name: 'No onion', fils: 0 },
    ])
    expect(readOptions('جبنة ٤، أفوكادو +٦')).toEqual([
      { name: 'جبنة', fils: 400 },
      { name: 'أفوكادو', fils: 600 },
    ])
    expect(readOptions('Same, same')).toBeNull()
  })

  it('prices a dish at its smallest size and adds the rest', () => {
    const read = readGroups({ sizes: 'Large 22, Small 18', choice: 'Milk: Full fat, Oat +3' })
    expect(read.basePriceFils).toBe(1_800)
    expect(read.groups).toMatchObject([
      {
        kind: 'size',
        options: [
          { name: 'Large', fils: 400 },
          { name: 'Small', fils: 0 },
        ],
      },
      { kind: 'choice', name: 'Milk', options: [{ name: 'Full fat' }, { name: 'Oat', fils: 300 }] },
    ])
  })

  it('names the column it cannot read', () => {
    expect(readGroups({ sizes: 'Small, Large' }).bad).toBe('sizes')
    expect(readGroups({ sizes: 'Only 5' }).bad).toBe('sizes')
    expect(readGroups({ extras: 'a, a' }).bad).toBe('extras')
  })
})
