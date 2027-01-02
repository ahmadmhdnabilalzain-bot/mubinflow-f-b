import { localTime } from '@mubinflow/core'
import { describe, expect, it } from 'vitest'
import { EMIRATE_CENTRES, iftarState, maghribOf, readyBy, releaseAtFor } from './iftar.ts'

const dubai = EMIRATE_CENTRES.DXB

describe('iftar at Maghrib', () => {
  it('takes the time typed in over the worked-out one, for that day only', () => {
    const official = { '2027-02-08': '18:10' }
    const typed = maghribOf('2027-02-08', dubai, official)
    expect(typed?.source).toBe('official')
    expect(localTime(typed?.at as Date)).toBe('18:10')
    const next = maghribOf('2027-02-09', dubai, official)
    expect(next?.source).toBe('calculated')
    expect(localTime(next?.at as Date)).toMatch(/^18:0[5-9]$/)
  })

  it('sends a ticket to the kitchen early enough to be ready and carried', () => {
    const maghrib = new Date('2027-02-08T14:10:00Z')
    const ready = readyBy(maghrib, 5)
    expect(localTime(ready)).toBe('18:05')
    expect(localTime(releaseAtFor(ready, null, 20))).toBe('17:45')
    expect(localTime(releaseAtFor(ready, 45, 20))).toBe('17:20')
    expect(localTime(releaseAtFor(ready, 8, 20))).toBe('17:45')
  })

  it('counts an order as far as its slowest ticket', () => {
    expect(iftarState(['held', 'preparing'])).toBe('cooking')
    expect(iftarState(['ready', 'new'])).toBe('waiting')
    expect(iftarState(['held', 'ready'])).toBe('held')
    expect(iftarState(['ready', 'served'])).toBe('ready')
    expect(iftarState(['served'])).toBe('served')
  })
})
