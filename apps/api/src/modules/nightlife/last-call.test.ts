import { complianceApi, nightlifeApi, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { idChecked } from '../../../test/id-checked.ts'
import { seedNightMenu, setUpNights } from '../../../test/night-fixture.ts'

/** The licence says when the bar stops: the floor is told in time, table by table. */
let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

async function bar() {
  t.clock.set('2027-01-01T08:00:00Z')
  const company = await t.company({ venueTypes: ['lounge'], alcoholLicensed: true })
  const menu = await seedNightMenu(t, company)
  await setUpNights(company, menu.items)
  const { owner } = company
  const { settings } = await owner.call(complianceApi.serving)
  await owner.call(complianceApi.saveServing, {
    body: { ...settings, alcoholFrom: '18:00', alcoholTo: '02:00' },
  })
  // 23:00 in Dubai.
  t.clock.set('2027-01-01T19:00:00Z')
  const tab = await owner.call(nightlifeApi.openTab, { body: { name: 'Samir' } })
  await idChecked(owner, tab.orderId)
  await owner.call(nightlifeApi.addDrink, { params: { id: tab.id }, body: { menuItemId: menu.items.mojito } })
  const notices = () =>
    t.as(company, (ctx) =>
      ctx.tx
        .selectFrom('platform.notification')
        .select('params')
        .where('kind', '=', 'nightlife.last_call')
        .execute(),
    )
  return { company, owner, menu, tab, notices }
}

describe('last call', () => {
  it('tells the floor once, lists who is still to be told, and remembers who was', async () => {
    const v = await bar()
    expect(await v.owner.call(nightlifeApi.lastCall)).toMatchObject({ state: 'serving', bills: [] })
    await t.app.worker.runDueSchedules()
    expect(await v.notices()).toEqual([])

    // 01:35: twenty-five minutes left.
    t.clock.set('2027-01-01T21:35:00Z')
    await t.app.worker.runDueSchedules()
    t.clock.advance({ minutes: 2 })
    await t.app.worker.runDueSchedules()
    expect((await v.notices()).map((n) => n.params)).toMatchObject([{ time: '02:00' }])

    const board = await v.owner.call(nightlifeApi.lastCall)
    expect(board).toMatchObject({ state: 'last_call', closesAt: '02:00', minutesLeft: 23 })
    expect(board?.bills).toMatchObject([{ orderId: v.tab.orderId, where: 'Samir', toldBy: null }])

    const tell = () => v.owner.call(nightlifeApi.lastCallTold, { params: { id: v.tab.orderId } })
    await tell()
    await tell()
    expect((await v.owner.call(nightlifeApi.lastCall))?.bills[0]?.toldBy).toEqual(expect.any(String))

    // 02:00: the till itself refuses, whoever asks.
    t.clock.set('2027-01-01T22:00:00Z')
    expect(await v.owner.call(nightlifeApi.lastCall)).toMatchObject({ state: 'closed', bills: [] })
    await expect(
      v.owner.call(orderingApi.addLines, {
        params: { id: v.tab.orderId },
        body: { lines: [{ menuItemId: v.menu.items.mojito, qty: 1_000 }], send: true },
      }),
    ).rejects.toMatchObject({ code: 'serve_outside_hours' })
  })

  it('says nothing where no hour is set', async () => {
    t.clock.set('2027-01-01T08:00:00Z')
    const company = await t.company({ venueTypes: ['lounge'], alcoholLicensed: true })
    expect(await company.owner.call(nightlifeApi.lastCall)).toBeNull()
  })
})
