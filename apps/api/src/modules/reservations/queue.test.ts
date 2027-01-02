import { reservationsApi as api, BookingRules, floorApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'

// Joining the waiting list from one's own phone. The clock starts on Friday 1 January 2027, 13:00 in Dubai.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

async function venue(rules: Record<string, unknown> = { waitlistOnline: true }) {
  t.clock.set('2027-01-01T09:00:00Z')
  const company = await t.company()
  await company.owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 1, seats: 4 }] } })
  await company.owner.call(api.saveRules, { body: BookingRules.parse({ online: true, ...rules }) })
  const guest = t.anonymous()
  const join = (phone: string, more: Record<string, unknown> = {}) =>
    guest.call(api.onlineWait, {
      params: { branchId: company.branchId },
      body: { partySize: 2, name: 'Noor', phone, language: 'en', requestKey: crypto.randomUUID(), ...more },
    })
  const mine = (token: string) => guest.call(api.myBooking, { params: { token } })
  const list = async () => (await company.owner.call(api.day, { query: {} })).reservations
  return { company, owner: company.owner, guest, join, mine, list }
}

const code = (work: Promise<unknown>) =>
  work.then(
    () => 'ok',
    (e: { code: string }) => e.code,
  )

describe('the queue from a phone', () => {
  it('shows the host the party, and the guest their place, until the table is ready', async () => {
    const v = await venue()
    const first = await v.join('0501111111', { allergies: ['milk'], allergyConsent: true })
    t.clock.set('2027-01-01T09:01:00Z')
    const second = await v.join('0502222222')
    expect(first.booking).toMatchObject({ status: 'waiting', waitAhead: 0 })
    expect(second.booking).toMatchObject({ status: 'waiting', waitAhead: 1 })
    expect((await v.list()).map((r) => [r.status, r.allergies])).toEqual([
      ['waiting', ['milk']],
      ['waiting', []],
    ])
    const id = (await v.list())[0]?.id as string
    await v.owner.call(api.setStatus, { params: { id }, body: { action: 'ready' } })
    expect(await v.mine(first.token)).toMatchObject({ status: 'ready', waitAhead: null })
    expect(await v.mine(second.token)).toMatchObject({ waitAhead: 0 })
    // Leaving costs nothing and needs no notice.
    await v.guest.call(api.myCancel, { params: { token: second.token } })
    expect(await v.mine(second.token)).toMatchObject({ status: 'cancelled' })
  })

  it('takes one place per tap and number, and never hands a place to whoever types the number', async () => {
    const v = await venue()
    const key = crypto.randomUUID()
    const made = await v.join('0503333333', { requestKey: key })
    expect((await v.join('0503333333', { requestKey: key })).token).toBe(made.token)
    expect(await code(v.join('050 333 3333'))).toBe('already_waiting')
    const both = await Promise.all([code(v.join('0504444444')), code(v.join('0504444444'))])
    expect(both.sort()).toEqual(['already_waiting', 'ok'])
    expect(await v.list()).toHaveLength(2)
  })

  it('is closed when switched off and outside the venue’s hours', async () => {
    const off = await venue({})
    expect(await code(off.join('0505555555'))).toBe('waitlist_closed')
    const v = await venue()
    t.clock.set('2027-01-01T03:00:00Z')
    expect(await code(v.join('0506666666'))).toBe('waitlist_closed')
    const seen = await v.guest.call(api.venue, { params: { branchId: v.company.branchId } })
    expect(seen.waitlist).toBe(false)
  })
})
