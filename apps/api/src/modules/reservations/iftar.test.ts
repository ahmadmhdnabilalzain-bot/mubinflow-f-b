import { reservationsApi as api, BookingRules, floorApi, iftarApi, orderingApi } from '@mubinflow/contracts'
import { localTime } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { giveTrn, payOnline, useTestGateway } from '../../../test/payments-fixture.ts'

// An iftar evening, by estimate the second of Ramadan 2027, in Dubai. Maghrib is a few minutes after six.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const DAY = '2027-02-09'
const time = (iso: string | null | undefined) => (iso ? localTime(new Date(iso)) : null)
const clock = (hhmm: string) => new Date(`${DAY}T${hhmm}:00+04:00`).toISOString()
const minutes = (iso: string, by: number) => new Date(Date.parse(iso) + by * 60_000).toISOString()

async function venue({ iftar = true } = {}) {
  t.clock.set(clock('10:00'))
  const company = await t.company()
  const owner = company.owner
  await owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 4, seats: 4 }] } })
  const menu: SeededMenu = await seedMenu(t, company)
  await giveTrn(company)
  await useTestGateway(company)
  await owner.call(api.saveRules, { body: BookingRules.parse({ online: true, orderAhead: true }) })
  const typed = async (official: Record<string, string>, enabled = true) =>
    owner.call(iftarApi.saveIftar, { body: { enabled, place: null, runMinutes: 5, official } })
  if (iftar) await typed({})
  const guest = t.anonymous()
  let phone = 0
  const book = async (at: string) => {
    phone += 1
    const { token } = await guest.call(api.onlineBook, {
      params: { branchId: company.branchId },
      body: {
        date: DAY,
        time: at,
        partySize: 2,
        name: `Family ${phone}`,
        phone: `050765432${phone}`,
        language: 'en',
        requestKey: crypto.randomUUID(),
      },
    })
    const view = () => guest.call(api.myOrderAhead, { params: { token } })
    const send = (more: Record<string, unknown> = {}) =>
      guest.call(api.myOrderSend, {
        params: { token },
        body: {
          lines: [{ menuItemId: menu.items.margherita, qty: 2_000 }],
          readyAt: clock(at),
          acceptRule: true,
          language: 'en',
          ...more,
        },
      })
    const paid = async (more: Record<string, unknown> = { atMaghrib: true }) => {
      await payOnline(t, (await send(more)).payUrl)
      await t.drainEvents()
    }
    return { token, view, send, paid }
  }
  const board = () => owner.call(iftarApi.iftarKitchen)
  const ticket = async () => (await owner.call(orderingApi.kitchen, { query: {} })).tickets
  const run = async (at: string) => {
    t.clock.set(at)
    await t.app.worker.runDueSchedules()
  }
  return { company, owner, menu, guest, book, board, ticket, run, typed }
}

describe('iftar at Maghrib', () => {
  it('offers the moment only while switched on, and only around that hour', async () => {
    const off = await venue({ iftar: false })
    const early = await off.book('17:30')
    expect((await early.view()).maghrib).toBeNull()
    await expect(early.send({ atMaghrib: true })).rejects.toMatchObject({ code: 'ready_time' })

    const v = await venue()
    const iftar = await v.book('17:30')
    expect(time((await iftar.view()).maghrib)).toMatch(/^18:0[5-9]$/)
    const lunch = await v.book('13:00')
    expect((await lunch.view()).maghrib).toBeNull()
  })

  it('has the food ready a few minutes before Maghrib and late after that', async () => {
    const v = await venue()
    const family = await v.book('17:30')
    const maghrib = (await family.view()).maghrib as string
    await family.paid()
    expect((await family.view()).order).toMatchObject({ state: 'paid', readyAt: maghrib })

    const ready = minutes(maghrib, -5)
    // The usual notice is 20 minutes before it has to be ready.
    const start = minutes(ready, -20)
    expect((await v.board()).orders).toMatchObject([
      { state: 'held', startsAt: start, dishes: [{ name: 'Margherita', qty: 2_000 }] },
    ])
    await v.run(minutes(start, -1))
    expect((await v.ticket())[0]).toMatchObject({ state: 'held', atMaghrib: true })
    await v.run(start)
    expect((await v.ticket())[0]).toMatchObject({ state: 'new', dueBy: ready, dueAt: maghrib })
    expect((await v.board()).orders[0]?.state).toBe('waiting')
  })

  it('moves food not yet started when the official time is typed in', async () => {
    const v = await venue()
    const family = await v.book('17:30')
    await family.paid()
    const worked = (await v.board()).maghribAt
    const setup = await v.typed({ [DAY]: '18:20' })
    expect(setup.days.find((d) => d.date === DAY)).toMatchObject({
      official: '18:20',
      calculated: time(worked),
    })
    expect(await v.board()).toMatchObject({
      source: 'official',
      maghribAt: clock('18:20'),
      orders: [{ startsAt: clock('17:55') }],
    })
    expect((await family.view()).order?.readyAt).toBe(clock('18:20'))
  })

  it('is counted down until a runner has it on the table', async () => {
    const v = await venue()
    const waiter = await t.person(v.company, 'waiter')
    const cook = await t.person(v.company, 'kitchen')
    const family = await v.book('17:30')
    await family.paid()
    await v.run(clock('17:45'))
    const [made] = await v.ticket()
    const id = made?.id as string
    await cook.call(orderingApi.bumpTicket, { params: { id }, body: { from: 'new' } })
    expect((await cook.call(iftarApi.iftarKitchen)).orders[0]?.state).toBe('cooking')
    await cook.call(orderingApi.bumpTicket, { params: { id }, body: { from: 'preparing' } })
    expect((await waiter.call(iftarApi.iftarRunners)).orders[0]).toMatchObject({
      state: 'ready',
      readyTicketIds: [id],
    })
    await waiter.call(orderingApi.bumpTicket, { params: { id }, body: { from: 'ready' } })
    expect((await waiter.call(iftarApi.iftarRunners)).orders[0]?.state).toBe('served')
    await expect(
      waiter.call(iftarApi.saveIftar, { body: { enabled: false, place: null, runMinutes: 5, official: {} } }),
    ).rejects.toMatchObject({ status: 403 })
    await expect(cook.call(iftarApi.iftarRunners)).rejects.toMatchObject({ status: 403 })
  })

  it('stops following Maghrib when the guest chooses a time of their own', async () => {
    const v = await venue()
    const family = await v.book('17:30')
    await family.paid()
    await v.guest.call(api.myOrderTime, {
      params: { token: family.token },
      body: { readyAt: clock('18:30') },
    })
    expect((await v.board()).orders).toEqual([])
    await v.typed({ [DAY]: '18:20' })
    expect((await family.view()).order?.readyAt).toBe(clock('18:30'))
  })

  it('keeps another company out of the countdown', async () => {
    const v = await venue()
    await (await v.book('17:30')).paid()
    const other = await t.company()
    expect((await other.owner.call(iftarApi.iftarKitchen)).orders).toEqual([])
  })
})
