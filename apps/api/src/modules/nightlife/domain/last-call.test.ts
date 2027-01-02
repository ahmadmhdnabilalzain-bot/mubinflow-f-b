import { describe, expect, it } from 'vitest'
import { lastCall } from './last-call.ts'

const bar = { from: '18:00', to: '02:00' }

describe('last call', () => {
  it('serves, then calls last orders, then is closed, also past midnight', () => {
    expect(lastCall('23:00', bar, 30)).toEqual({ state: 'serving', closesAt: '02:00', minutesLeft: 180 })
    expect(lastCall('01:30', bar, 30)).toEqual({ state: 'last_call', closesAt: '02:00', minutesLeft: 30 })
    expect(lastCall('01:59', bar, 30)).toMatchObject({ state: 'last_call', minutesLeft: 1 })
    expect(lastCall('02:00', bar, 30)).toMatchObject({ state: 'closed', minutesLeft: 0 })
    expect(lastCall('17:59', bar, 30)).toMatchObject({ state: 'closed' })
    expect(lastCall('18:00', bar, 30)).toMatchObject({ state: 'serving', minutesLeft: 480 })
  })

  it('says nothing where the licence names no last hour', () => {
    expect(lastCall('23:00', { from: '18:00', to: null }, 30)).toBeNull()
  })

  it('calls nothing ahead of time when the owner wants no warning', () => {
    expect(lastCall('01:59', bar, 0)).toMatchObject({ state: 'serving' })
  })
})
