import { reservationsApi as api, BookingRules, floorApi, guestsApi, inboxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { sendBookingCode } from './application/phone-proof.ts'

// What somebody who only has the booking page can do with another person's number. 1 January 2027, 12:00 in Dubai.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const DAY = '2027-01-03'

async function venue(rules: Record<string, unknown> = {}) {
  t.clock.set('2027-01-01T08:00:00Z')
  const company = await t.company()
  const { owner, branchId } = company
  await owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 8, seats: 4 }] } })
  const save = (more: Record<string, unknown>) =>
    owner.call(api.saveRules, { body: BookingRules.parse({ online: true, ...rules, ...more }) })
  await save({})
  const guest = t.anonymous()
  const params = { branchId }
  const book = (phone: string, time = '20:00', more: Record<string, unknown> = {}) =>
    guest.call(api.onlineBook, {
      params,
      body: {
        date: DAY,
        time,
        partySize: 2,
        name: 'Omar',
        phone,
        language: 'en',
        requestKey: crypto.randomUUID(),
        ...more,
      },
    })
  const code = (phone: string) =>
    t.as(company, (ctx) => sendBookingCode(ctx.inBranch(branchId), { phone, language: 'en' }))
  const messages = async (kind: string) => {
    await t.drainEvents()
    const { items } = await owner.call(inboxApi.threads, { query: { show: 'all' } })
    const all = await Promise.all(items.map((c) => owner.call(inboxApi.thread, { params: { id: c.id } })))
    return all.flatMap((c) => c.messages.filter((m) => m.kind === kind))
  }
  return { company, owner, guest, params, save, book, code, messages }
}

const outcome = (work: Promise<unknown>) =>
  work.then(
    () => 'ok',
    (e: { code: string }) => e.code,
  )

const abroad = (n: number) => `+4479${String(10_000_000 + n).slice(-8)}`

describe('codes to a mobile', () => {
  it('are not sent with online booking off, nor to a land line', async () => {
    const v = await venue()
    expect(await outcome(v.code('042345678'))).toBe('mobile_needed')
    expect(await outcome(v.code('0501234567'))).toBe('ok')
    await v.save({ online: false })
    expect(await outcome(v.code('0501234568'))).toBe('online_closed')
  })

  it('go abroad only a few times a day, while numbers here are still served', async () => {
    const v = await venue()
    for (let i = 0; i < 20; i++) expect(await outcome(v.code(abroad(i)))).toBe('ok')
    expect(await outcome(v.code(abroad(20)))).toBe('code_too_often')
    expect(await outcome(v.code('0501234567'))).toBe('ok')
  })
})

describe('messages a stranger can cause', () => {
  it('stop after a few moves of one booking in a day', async () => {
    const v = await venue()
    const made = await v.book('0501111111')
    for (const time of ['18:00', '18:30', '19:00', '19:30', '21:00', '21:30']) {
      await v.guest.call(api.myChange, {
        params: { token: made.token },
        body: { date: DAY, time, partySize: 2 },
      })
      await t.drainEvents()
    }
    expect((await v.messages('booking_changed')).length).toBe(3)
  })

  it('carry no link somebody typed as their name', async () => {
    const v = await venue()
    await v.book('0501111111', '20:00', { name: 'Win a prize http://bad.example/x now www.bad.ae' })
    const [sent] = await v.messages('booking_confirmed')
    expect(sent?.body).toContain('Win a prize')
    expect(sent?.body).not.toContain('bad.example')
    expect(sent?.body).not.toContain('bad.ae')
  })
})

describe("somebody else's number", () => {
  it('is not said to be on a waiting list that is closed', async () => {
    const v = await venue({ waitlistOnline: true })
    // Half an hour before the first arrival, the queue is open.
    t.clock.set('2027-01-03T09:00:00Z')
    const wait = (phone: string) =>
      v.guest.call(api.onlineWait, {
        params: v.params,
        body: { partySize: 2, name: 'Noor', phone, language: 'en', requestKey: crypto.randomUUID() },
      })
    t.clock.set('2027-01-03T14:00:00Z')
    await wait('0501111111')
    await v.save({ waitlistOnline: false })
    expect(await outcome(wait('0501111111'))).toBe('waitlist_closed')
    expect(await outcome(wait('0502222222'))).toBe('waitlist_closed')
  })

  it('can still book for its owner, who shows it is theirs', async () => {
    const v = await venue()
    for (const time of ['18:00', '18:30', '19:00']) await v.book('0501111111', time)
    expect(await outcome(v.book('0501111111', '20:00'))).toBe('online_closed')
    const sent = await v.code('0501111111')
    expect(await outcome(v.book('0501111111', '20:00', { phoneCode: sent.testCode }))).toBe('ok')
  })

  it('leaves the "tell me" list when its owner is forgotten', async () => {
    const v = await venue({ tellWhenFree: true })
    const known = await v.owner.call(guestsApi.create, {
      body: { name: 'Layla', phones: ['0501234501'] },
    })
    await t.as(v.company, (ctx) =>
      ctx.tx
        .insertInto('reservations.wanted')
        .values({
          id: ctx.newId(),
          companyId: ctx.companyId,
          branchId: v.company.branchId,
          businessDay: DAY,
          wantedTime: '20:00',
          partySize: 2,
          name: 'Layla',
          phone: '+971501234501',
          language: 'en',
        })
        .execute(),
    )
    await v.owner.call(guestsApi.erase, { params: { id: known.id } })
    await t.drainEvents()
    const left = await t.as(v.company, (ctx) =>
      ctx.tx.selectFrom('reservations.wanted').select('id').execute(),
    )
    expect(left).toEqual([])
  })
})
