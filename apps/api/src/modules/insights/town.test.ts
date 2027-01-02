import { identityApi, insightsApi, paymentsApi } from '@mubinflow/contracts'
import { addDays, newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

let t: TestApp
let co: TestCompany
let menu: Awaited<ReturnType<typeof seedMenu>>

/** The clock moves by weeks here, further than a sign-in lasts. */
async function at(moment: string) {
  t.clock.set(moment)
  const login = await t.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  co.owner = new Client(t.app, { token: login.token, branchId: co.branchId, companyId: co.companyId })
}

async function sell(day: string, pizzas: number) {
  await at(`${day}T09:00:00Z`)
  await co.owner
    .call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 10_000 } })
    .catch(() => null)
  const { checkId } = await counterOrder(co.owner, [
    { menuItemId: menu.items.margherita, qty: pizzas * 1_000 },
  ])
  const check = await co.owner.call(paymentsApi.check, { params: { id: checkId } })
  await co.owner.call(paymentsApi.pay, {
    params: { id: checkId },
    body: { paymentId: newId(), method: 'cash', amountFils: check.cashDueFils },
  })
  await t.drainEvents()
}

const derby = (day: string) => ({
  kind: 'match' as const,
  title: 'City derby',
  from: day,
  to: day,
  branchId: null,
})

beforeAll(async () => {
  t = await createTestApp()
  co = await t.company()
  await giveTrn(co)
  menu = await seedMenu(t, co)
  // Fridays before Ramadan: four pizzas, but ten on the night of the match.
  for (let i = 0; i < 4; i++) await sell(addDays('2027-01-08', 7 * i), i === 2 ? 10 : 4)
}, 240_000)
afterAll(() => t.close())

describe('what is on in town', () => {
  const past = newId()
  const next = newId()

  it('says what the last one did, and puts it into the forecast and the dishes to expect', async () => {
    await at('2027-02-02T08:00:00Z')
    // 22 January is the Friday with ten.
    await co.owner.call(insightsApi.saveTownEvent, { params: { id: past }, body: derby('2027-01-22') })
    await co.owner.call(insightsApi.saveTownEvent, { params: { id: next }, body: derby('2027-02-05') })
    const events = await co.owner.call(insightsApi.townEvents, { query: {} })
    expect(events.map((e) => e.id)).toEqual([next, past])
    // Ten against four is half as much again and more: a forecast is never more than doubled.
    expect(events[0]?.effect).toEqual({ liftBp: 10_000, days: 1, from: 'same' })
    expect(events[1]?.effect).toMatchObject({ liftBp: 15_000, days: 1 })

    const forecast = await co.owner.call(insightsApi.forecast, { query: {} })
    const friday = forecast.days.find((d) => d.date === '2027-02-05')
    const plain = forecast.days.find((d) => d.date === '2027-02-04')
    expect(friday?.town).toEqual({ titles: ['City derby'], liftBp: 10_000 })
    expect(plain?.town).toEqual({ titles: [], liftBp: null })
    const ordinary = await co.owner.call(insightsApi.demand, { query: { date: '2027-02-05' } })
    await co.owner.call(insightsApi.removeTownEvent, { params: { id: next } })
    const without = await co.owner.call(insightsApi.demand, { query: { date: '2027-02-05' } })
    const qty = (d: typeof ordinary) => d.dishes.find((x) => x.menuItemId === menu.items.margherita)?.totalQty
    expect(ordinary.town.liftBp).toBe(10_000)
    expect(qty(ordinary)).toBe((qty(without) ?? 0) * 2)
    // The forecast itself is the ordinary one twice over, without the match night in the ordinary one.
    const usual = (await co.owner.call(insightsApi.forecast, { query: {} })).days.find(
      (d) => d.date === '2027-02-05',
    )
    expect(friday?.salesFils).toBe((usual?.salesFils ?? 0) * 2)
  })

  it('brings a sheet in once however often, and names the row it cannot read', async () => {
    const rows = [
      { title: 'Spring break', from: '22/03/2027', to: '02/04/2027', kind: 'School holiday' },
      { title: 'Concert on the beach', from: '2027-03-05' },
    ]
    expect(await co.owner.call(insightsApi.importTownEvents, { body: { rows } })).toEqual({ saved: 2 })
    await co.owner.call(insightsApi.importTownEvents, { body: { rows } })
    const events = await co.owner.call(insightsApi.townEvents, { query: {} })
    expect(events.filter((e) => e.title === 'Spring break')).toEqual([
      expect.objectContaining({ kind: 'school_holiday', from: '2027-03-22', to: '2027-04-02' }),
    ])
    await expect(
      co.owner.call(insightsApi.importTownEvents, {
        body: { rows: [rows[0] as never, { title: 'x', from: 'soon' }] },
      }),
    ).rejects.toMatchObject({ code: 'event_row', details: { row: 3 } })
  })

  it('is not for a waiter, and another company sees nothing', async () => {
    const waiter = await t.person(co, 'waiter')
    await expect(waiter.call(insightsApi.townEvents, { query: {} })).rejects.toMatchObject({
      code: 'forbidden',
    })
    await expect(
      waiter.call(insightsApi.saveTownEvent, { params: { id: newId() }, body: derby('2027-02-05') }),
    ).rejects.toMatchObject({ code: 'forbidden' })
    const other = await t.company()
    expect(await other.owner.call(insightsApi.townEvents, { query: {} })).toEqual([])
  })
})
