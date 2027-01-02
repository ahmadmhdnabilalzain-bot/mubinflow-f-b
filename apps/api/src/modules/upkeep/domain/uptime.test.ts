import { describe, expect, it } from 'vitest'
import { uptimeOf } from './uptime.ts'

const first = new Date('2027-01-01T00:00:00Z')
const after = (minutes: number) => new Date(first.getTime() + minutes * 60_000 + 5_000)

describe('uptime', () => {
  it('says nothing before there is an hour to go by', () => {
    expect(uptimeOf(null, after(0), 0).percent).toBeNull()
    expect(uptimeOf(first, after(59), 59).percent).toBeNull()
  })

  it('is the share of minutes in which the server was running, never rounded up', () => {
    expect(uptimeOf(first, after(1_000), 1_000)).toMatchObject({ percent: 100, downMinutes: 0 })
    expect(uptimeOf(first, after(1_000), 990)).toMatchObject({ percent: 99, downMinutes: 10 })
    expect(uptimeOf(first, after(43_200), 43_199).percent).toBe(99.99)
  })
})
