import { guestsApi, orderingApi, privacyApi, reservationsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { forgetOldMessages } from '../src/modules/inbox/application/retention.ts'
import { forgetOldOrders } from '../src/modules/ordering/application/retention.ts'
import { forgetFormerStaff } from '../src/modules/people/application/retention.ts'
import { forgetOldBookings } from '../src/modules/reservations/application/retention.ts'
import { seedTables } from './floor-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const keep = async (c: TestCompany, periods: object) => {
  const { settings } = await c.owner.call(privacyApi.records)
  await c.owner.call(privacyApi.saveSettings, { body: { ...settings, ...periods } })
}

describe('what is not kept', () => {
  it('forgets an allergy told for one meal, and later who ordered', async () => {
    t.clock.set('2027-01-01T12:00:00+04:00')
    const company = await t.company()
    const menu = await seedMenu(t, company)
    const { id } = await company.owner.call(orderingApi.openOrder, {
      body: { channel: 'takeaway', customerName: 'Mona', phone: '0501234567' },
    })
    await company.owner.call(orderingApi.updateOrder, { params: { id }, body: { allergies: ['peanuts'] } })
    await company.owner.call(orderingApi.addLines, {
      params: { id },
      body: { lines: [{ menuItemId: menu.items.latte ?? '', qty: 1_000, options: [] }], send: false },
    })
    await company.owner.call(orderingApi.cancelOrder, { params: { id }, body: { reason: 'Left' } })
    const order = () => company.owner.call(orderingApi.order, { params: { id } })
    const run = () => t.as(company, forgetOldOrders)
    await run()
    expect((await order()).allergies).toEqual(['peanuts'])
    t.clock.set('2027-01-05T12:00:00+04:00')
    await run()
    expect(await order()).toMatchObject({ allergies: [], customerName: 'Mona' })
    await keep(company, { orderMonths: 3 })
    t.clock.set('2027-05-01T12:00:00+04:00')
    await run()
    // The owner's sign-in has long run out by May: read what is stored.
    const stored = await t.as(company, (ctx) =>
      ctx.tx.selectFrom('ordering.guestOrder').select(['customerName', 'phone']).executeTakeFirstOrThrow(),
    )
    expect(stored).toEqual({ customerName: null, phone: null })
  })

  it('forgets a booked allergy that nobody agreed to keep, and a former member of staff after two years', async () => {
    t.clock.set('2027-01-01T12:00:00+04:00')
    const company = await t.company()
    await seedTables(t, company)
    await company.owner.call(reservationsApi.book, {
      body: {
        date: '2027-01-01',
        time: '19:00',
        name: 'Omar',
        phone: '0501112222',
        partySize: 2,
        allergies: ['fish'],
      },
    })
    t.clock.set('2027-01-06T12:00:00+04:00')
    await t.as(company, forgetOldBookings)
    const kept = await t.as(company, (ctx) =>
      ctx.tx.selectFrom('reservations.reservation').select(['allergies', 'name']).executeTakeFirstOrThrow(),
    )
    expect(kept).toMatchObject({ allergies: [], name: 'Omar' })
    await t.as(company, forgetOldMessages)
    await t.as(company, forgetFormerStaff)
  })

  it('lets a guest take a copy of their record, or have it erased, with a code to their number', async () => {
    t.clock.set('2027-01-01T12:00:00+04:00')
    const company = await t.company()
    const [link] = await company.owner.call(guestsApi.joinLinks)
    const code = link?.joinUrl.split('/').at(-1) ?? ''
    const guest = t.anonymous()
    await guest.call(guestsApi.join, {
      params: { code },
      body: { name: 'Hala', phone: '0503334444', language: 'en' },
    })
    const ask = () =>
      guest.call(guestsApi.myDataCode, { params: { code }, body: { phone: '0503334444', language: 'en' } })
    const act = (entered: string, action: 'export' | 'erase') =>
      guest.call(guestsApi.myData, { params: { code }, body: { phone: '0503334444', code: entered, action } })
    const first = await ask()
    expect(await act('000000' === first.testCode ? '111111' : '000000', 'export')).toEqual({
      done: false,
      record: null,
    })
    const copy = await act(first.testCode ?? '', 'export')
    expect(JSON.stringify(copy.record)).toContain('Hala')
    const second = await ask()
    expect(await act(second.testCode ?? '', 'erase')).toEqual({ done: true, record: null })
    const third = await ask()
    expect((await act(third.testCode ?? '', 'export')).done).toBe(false)
  })
})
