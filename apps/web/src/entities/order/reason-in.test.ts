import { describe, expect, it } from 'vitest'
import { reasonIn } from './reason-in.ts'

const usual = [
  { name: "Manager's gift", nameAr: 'هدية المدير' },
  { name: 'Regular guest', nameAr: 'ضيف دائم' },
]
const arabic = (r: { name: string; nameAr: string | null }) => r.nameAr ?? r.name
const english = (r: { name: string }) => r.name

describe('a stored reason', () => {
  it('is read in Arabic when a usual one was picked on an English screen', () => {
    expect(reasonIn(usual, "Manager's gift", arabic, '، ')).toBe('هدية المدير')
  })

  it('is read in English when it was picked on an Arabic screen', () => {
    expect(reasonIn(usual, 'ضيف دائم', english, ', ')).toBe('Regular guest')
  })

  it('translates each of several, and keeps words of the cashier as typed', () => {
    expect(reasonIn(usual, "Manager's gift, cold soup", arabic, '، ')).toBe('هدية المدير، cold soup')
  })

  it('leaves own words with a comma alone', () => {
    expect(reasonIn(usual, 'Late, and cold', arabic, '، ')).toBe('Late, and cold')
  })
})
