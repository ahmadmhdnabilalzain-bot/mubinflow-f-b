import { describe, expect, it } from 'vitest'
import { nextFreeTime, pace } from './guest.ts'

const at = (clock: string) => Date.parse(`2027-01-01T${clock}:00Z`)

describe('a busy kitchen', () => {
  const shop = { leadMinutes: 30, busyExtraMinutes: 20, busyPerQuarter: 2 }

  it('takes longer and fewer at a time, and only then', () => {
    expect(pace(shop, false)).toEqual({ leadMinutes: 30, perQuarter: null })
    expect(pace(shop, true)).toEqual({ leadMinutes: 50, perQuarter: 2 })
  })

  it('offers the next quarter of an hour with room', () => {
    const booked = [at('18:01'), at('18:14'), at('18:15'), at('18:20')]
    expect(nextFreeTime(booked, at('17:50'), 2)).toBe(at('17:50'))
    expect(nextFreeTime(booked, at('18:05'), 2)).toBe(at('18:30'))
    expect(nextFreeTime(booked, at('18:05'), 3)).toBe(at('18:05'))
  })

  it('says so when a whole day is full', () => {
    const booked = Array.from({ length: 200 }, (_, i) => at('00:00') + i * 15 * 60_000)
    expect(nextFreeTime(booked, at('00:00'), 1)).toBeNull()
  })
})
