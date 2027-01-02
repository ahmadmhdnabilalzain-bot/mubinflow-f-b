import { reservationsApi as api, BookingRules, floorApi, inboxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'

// Telling guests that a full time has freed up. The clock starts on Friday 1 January 2027, 12:00 in Dubai.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const DAY = '2027-01-01'

async function venue(rules: Record<string, unknown> = { tellWhenFree: true }) {
  t.clock.set('2027-01-01T08:00:00Z')
  const company = await t.company()
  await company.owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 1, seats: 4 }] } })
  await company.owner.call(api.saveRules, { body: BookingRules.parse({ online: true, ...rules }) })
  const guest = t.anonymous()
  const params = { branchId: company.branchId }
  const book = (phone: string) =>
    guest.call(api.onlineBook, {
      params,
      body: {
        date: DAY,
        time: '20:00',
        partySize: 2,
        name: 'Omar',
        phone,
        language: 'en',
        requestKey: crypto.randomUUID(),
      },
    })
  const want = (phone: string, time = '20:00') =>
    guest.call(api.onlineWant, {
      params,
      body: { date: DAY, time, partySize: 2, name: 'Sara', phone, language: 'en' },
    })
  const full = () => guest.call(api.onlineFull, { params, query: { date: DAY, partySize: 2 } })
  const told = async () => {
    await t.drainEvents()
    const { items } = await company.owner.call(inboxApi.threads, { query: { show: 'all' } })
    const all = await Promise.all(
      items.map((c) => company.owner.call(inboxApi.thread, { params: { id: c.id } })),
    )
    return all.flatMap((c) => c.messages.filter((m) => m.kind === 'table_free'))
  }
  return { company, guest, params, book, want, full, told }
}

const code = (work: Promise<unknown>) =>
  work.then(
    () => 'ok',
    (e: { code: string }) => e.code,
  )

describe('a full time that frees up', () => {
  it('is told once to everyone waiting for it, and the first to book has it', async () => {
    const v = await venue()
    const first = await v.book('0501111111')
    expect((await v.full()).map((s) => s.time)).toContain('20:00')
    await v.want('0502222222')
    await v.want('0502222222')
    await v.want('0503333333')
    expect(await v.told()).toEqual([])
    await v.guest.call(api.myCancel, { params: { token: first.token } })
    const messages = await v.told()
    expect(messages).toHaveLength(2)
    expect(messages[0]?.body).toContain(`/book/${v.company.branchId}?date=${DAY}&time=20%3A00&party=2`)
    const both = await Promise.all([code(v.book('0502222222')), code(v.book('0503333333'))])
    expect(both.filter((r) => r === 'ok')).toHaveLength(1)
    await t.drainEvents()
    expect(await v.told()).toHaveLength(2)
  })

  it('is asked about only where it is full and the venue offers it', async () => {
    const open = await venue()
    expect(await code(open.want('0504444444'))).toBe('not_full')
    const off = await venue({})
    await off.book('0505555555')
    expect(await off.full()).toEqual([])
    expect(await code(off.want('0506666666'))).toBe('not_full')
  })

  it('takes three requests a day from one number', async () => {
    const v = await venue()
    await v.book('0507777777')
    const results = []
    for (const time of ['19:30', '20:00', '20:30', '21:00'])
      results.push(await code(v.want('0508888888', time)))
    expect(results).toEqual(['ok', 'ok', 'ok', 'too_many_wanted'])
  })
})
