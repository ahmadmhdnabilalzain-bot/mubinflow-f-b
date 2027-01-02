import { insightsApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { registerForVat } from '../../../test/channels-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

/** Contests for the staff on what was really sold. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu

beforeAll(async () => {
  t = await createTestApp()
  t.clock.set('2027-01-01T15:00:00Z')
  company = await t.company()
  await registerForVat(company)
  menu = await seedMenu(t, company)
  await company.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 20_000 } })
})
afterAll(() => t.close())

const sell = async (who: TestCompany['owner'], menuItemId: string, qty: number) => {
  const opened = await who.call(orderingApi.openOrder, { body: { channel: 'takeaway' } })
  const order = await who.call(orderingApi.addLines, {
    params: { id: opened.id },
    body: { lines: [{ menuItemId, qty: qty * 1000 }], send: true },
  })
  await company.owner.call(paymentsApi.pay, {
    params: { id: order.checks[0]?.id ?? '' },
    body: {
      paymentId: newId(),
      method: 'bank_transfer',
      amountFils: order.checks[0]?.openFils ?? 0,
      detail: 'x',
    },
  })
  await t.drainEvents()
}
const contest = (over: Record<string, unknown> = {}) => ({
  name: 'Latte week',
  prize: 'Dinner for two',
  metric: 'dishes' as const,
  itemIds: [menu.items.latte],
  startsOn: '2027-01-01',
  endsOn: '2027-01-07',
  ...over,
})
const save = (body: ReturnType<typeof contest>, id = newId()) =>
  company.owner.call(insightsApi.saveContest, { params: { id }, body })

describe('a staff contest', () => {
  it('ranks people by what they sold and shows each their own', async () => {
    const waiter = await t.person(company, 'waiter')
    await sell(company.owner, menu.items.latte, 3)
    await sell(waiter, menu.items.latte, 1)
    await sell(waiter, menu.items.margherita, 5)
    await save(contest())
    await save(contest({ name: 'Money', metric: 'sales', itemIds: [] }))
    const list = await company.owner.call(insightsApi.contests)
    const dishes = list.find((c) => c.name === 'Latte week')
    expect(dishes?.standings.map((s) => [s.place, s.score])).toEqual([
      [1, 3],
      [2, 1],
    ])
    const mine = await waiter.call(insightsApi.myContests)
    const money = mine.find((c) => c.name === 'Money')
    // The waiter sees their own money and places, not a colleague's.
    expect(money?.mine?.score).toBeGreaterThan(0)
    expect(money?.places.filter((p) => p.score !== null)).toHaveLength(1)
    await expect(waiter.call(insightsApi.contests)).rejects.toMatchObject({ status: 403 })
  })

  it('cannot be about alcohol and needs an end that follows its start', async () => {
    await t.as(company, (ctx) =>
      ctx.tx
        .updateTable('catalog.item')
        .set({ containsAlcohol: true })
        .where('id', '=', menu.items.latte)
        .execute(),
    )
    await expect(save(contest())).rejects.toMatchObject({ code: 'contest_alcohol' })
    // What was sold of it stops counting.
    const list = await company.owner.call(insightsApi.contests)
    expect(list.find((c) => c.name === 'Latte week')?.standings).toEqual([])
    await expect(save(contest({ metric: 'sales', endsOn: '2026-12-31' }))).rejects.toMatchObject({
      code: 'contest_ends_before',
    })
  })
})
