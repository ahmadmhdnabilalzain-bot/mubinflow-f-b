import { describe, expect, it } from 'vitest'
import { numberFor } from './payment-number.ts'

describe('the number a payment is sent under', () => {
  it('is the same again after an answer that never came', () => {
    expect(numberFor('abc', [])).toBe('abc')
    expect(numberFor('abc', ['another'])).toBe('abc')
  })

  it('is a new one once the bill shows the money, and where none was kept', () => {
    expect(numberFor('abc', ['abc'])).not.toBe('abc')
    expect(numberFor(null, [])).toMatch(/^[0-9a-f-]{36}$/)
  })
})
