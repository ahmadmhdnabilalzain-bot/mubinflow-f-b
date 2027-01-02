import { describe, expect, it } from 'vitest'
import { isOwed } from './promises.ts'

describe('a promise', () => {
  it('is owed through its last day and not after, and never once closed', () => {
    const open = { state: 'open', validUntil: '2027-01-31' }
    expect(isOwed(open, '2027-01-31')).toBe(true)
    expect(isOwed(open, '2027-02-01')).toBe(false)
    expect(isOwed({ state: 'open', validUntil: null }, '2030-01-01')).toBe(true)
    expect(isOwed({ state: 'kept', validUntil: null }, '2027-01-01')).toBe(false)
  })
})
