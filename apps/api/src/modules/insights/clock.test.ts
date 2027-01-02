import { insightsApi, ledgerApi, paymentsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

let t: TestApp
let co: TestCompany
let menu: Awaited<ReturnType<typeof seedMenu>>
let rentId: string

const even = async () => (await co.owner.call(insightsApi.home, { query: {} })).profit?.breakEven

/** Pizzas sold and paid at a UAE hour. */
async function sell(day: string, hour: number, pizzas: number) {
  t.clock.set(`${day}T${String(hour - 4).padStart(2, '0')}:00:00Z`)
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

async function rent(date: string, grossFils: number) {
  await co.owner.call(ledgerApi.addExpense, {
    body: { date, accountId: rentId, grossFils, paidFrom: 'bank', branchId: co.branchId },
  })
  await t.drainEvents()
}

beforeAll(async () => {
  t = await createTestApp()
  co = await t.company()
  await giveTrn(co)
  menu = await seedMenu(t, co)
  rentId = (await co.owner.call(ledgerApi.accounts)).find((a) => a.key === 'rent')?.id ?? ''
  // Two Fridays before: a little at noon, most of it at eight in the evening.
  for (const day of ['2027-01-01', '2027-01-08']) {
    await sell(day, 12, 2)
    await sell(day, 20, 20)
  }
}, 120_000)
afterAll(() => t.close())

describe('the break-even clock', () => {
  it('says in the morning when the day should pay for itself, then when it did', async () => {
    const pizzaNet = await t.as(co, async (ctx) => {
      const line = await ctx.tx
        .selectFrom('insights.saleLine')
        .select(['netFils', 'qty'])
        .executeTakeFirstOrThrow()
      return Number(line.netFils) / (Number(line.qty) / 1_000)
    })
    // Rent of ten pizzas. Nothing has sold yet today: the share left is that of the last weeks.
    await rent('2027-01-15', Math.round(pizzaNet * 10))
    t.clock.set('2027-01-15T05:00:00Z')
    const morning = await even()
    expect(morning).toMatchObject({ reachedAt: null, usualDays: 2 })
    expect(morning?.salesFils).toBeGreaterThanOrEqual(Math.round(pizzaNet * 10))
    // Noon brings two pizzas, the other eight come in two fifths of the hour from eight.
    expect(morning?.expectedAt).toBe('20:25')

    await sell('2027-01-15', 13, 30)
    const after = await even()
    expect(after).toMatchObject({ reachedAt: '13:00', expectedAt: null })
  })

  it('does not promise a time a usual day would not reach, and guesses nothing from one earlier day', async () => {
    await rent('2027-01-22', 5_000_000)
    t.clock.set('2027-01-22T05:00:00Z')
    const heavy = await even()
    expect(heavy).toMatchObject({ reachedAt: null, expectedAt: null, usualDays: 3 })

    await rent('2027-01-09', 1_000)
    t.clock.set('2027-01-09T05:00:00Z')
    // No Saturday has traded before this one.
    expect(await even()).toMatchObject({ expectedAt: null, usualDays: 0 })
  })
})
