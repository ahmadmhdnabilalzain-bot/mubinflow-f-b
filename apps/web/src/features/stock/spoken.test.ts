import { describe, expect, it } from 'vitest'
import { spokenQty } from './spoken.ts'

describe('a number said aloud', () => {
  it('is read with its halves, in either language', () => {
    expect(spokenQty('12')).toBe('12')
    expect(spokenQty('2,5 bottles')).toBe('2.5')
    expect(spokenQty('3 and a half')).toBe('3.5')
    expect(spokenQty('half')).toBe('0.5')
    expect(spokenQty('٤ ونص')).toBe('4.5')
    expect(spokenQty('١٫٥')).toBe('1.5')
  })

  it('is nothing when no number was said', () => {
    expect(spokenQty('the chicken')).toBeNull()
  })
})
