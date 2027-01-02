import { catalogApi, identityApi, insightsApi, paymentsApi, peopleApi } from '@mubinflow/contracts'
import { addDays, newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

let t: TestApp
let co: TestCompany
let menu: Awaited<ReturnType<typeof seedMenu>>

/** The day the margherita got dearer. */
const DAY = '2027-01-15'
const list = () => co.owner.call(insightsApi.changes, { query: {} })

/** The clock moves by weeks here, further than a sign-in lasts. */
async function at(moment: string) {
  t.clock.set(moment)
  const login = await t.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  co.owner = new Client(t.app, { token: login.token, branchId: co.branchId, companyId: co.companyId })
}

async function sell(day: string, lines: { menuItemId: string; qty: number }[]) {
  await at(`${day}T09:00:00Z`)
  await co.owner
    .call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 10_000 } })
    .catch(() => null)
  const { checkId } = await counterOrder(co.owner, lines)
  const check = await co.owner.call(paymentsApi.check, { params: { id: checkId } })
  await co.owner.call(paymentsApi.pay, {
    params: { id: checkId },
    body: { paymentId: newId(), method: 'cash', amountFils: check.cashDueFils },
  })
  await t.drainEvents()
}

beforeAll(async () => {
  t = await createTestApp()
  co = await t.company()
  await giveTrn(co)
  menu = await seedMenu(t, co)
  // Ten days of business either side of the change, with the same latte trade and, after it, fewer pizzas.
  for (let i = 10; i >= 1; i--) {
    await sell(addDays(DAY, -i), [
      { menuItemId: menu.items.margherita, qty: 4_000 },
      { menuItemId: menu.items.latte, qty: 5_000 },
    ])
  }
  await at(`${DAY}T06:00:00Z`)
  const {
    id,
    status: _,
    version: __,
    placements: ___,
    ...item
  } = await co.owner.call(catalogApi.getItem, {
    params: { id: menu.items.margherita },
  })
  await co.owner.call(catalogApi.updateItem, {
    params: { id },
    body: { ...item, priceFils: item.priceFils + 500 },
  })
  await t.drainEvents()
  for (let i = 1; i <= 10; i++) {
    await sell(addDays(DAY, i), [
      { menuItemId: menu.items.margherita, qty: 1_000 },
      { menuItemId: menu.items.latte, qty: 5_000 },
    ])
  }
}, 240_000)
afterAll(() => t.close())

describe('before and after', () => {
  it('remembers a price change and waits 30 days before judging it', async () => {
    await at('2027-02-01T08:00:00Z')
    const [change] = await list()
    expect(change).toMatchObject({
      kind: 'price',
      day: DAY,
      judgedOn: '2027-02-14',
      result: null,
    })
    expect((change?.toFils ?? 0) - (change?.fromFils ?? 0)).toBe(500)
  })

  it('then says what the dish did, against the dishes that did not change', async () => {
    await at('2027-02-14T08:00:00Z')
    const [change] = await list()
    const result = change?.result
    expect(result).toMatchObject({
      verdict: 'down',
      against: 'other_dishes',
      beforeQty: 4_000,
      afterQty: 1_000,
      others: 0,
    })
    // The figure a day is the sum of the dish report over those days, over the days that traded.
    const report = await co.owner.call(insightsApi.report, {
      params: { report: 'items' },
      query: { from: addDays(DAY, -28), to: addDays(DAY, -1), compare: 'none' },
    })
    const row = report.rows.find((r) => r.key === menu.items.margherita)
    const money = row?.values[report.columns.findIndex((c) => c.key === 'profit_after_cost')] as number
    expect(result?.beforePerDayFils).toBe(Math.round(money / 10))
    expect(result?.againstBp).toBe(0)
  })

  it('judges a change noted by hand on sales, and shares the weeks with the others', async () => {
    const id = newId()
    await co.owner.call(insightsApi.noteChange, {
      params: { id },
      body: { kind: 'hours', title: 'Open from 8', day: addDays(DAY, 1), branchId: null },
    })
    const staffId = newId()
    await co.owner.call(peopleApi.saveStaff, {
      params: { id: staffId },
      body: {
        name: 'Ravi',
        job: 'waiter',
        homeBranchId: co.branchId,
        branchIds: [co.branchId],
        startDate: addDays(DAY, 2),
      },
    })
    const found = await list()
    const noted = found.find((c) => c.noteId === id)
    expect(noted).toMatchObject({ kind: 'hours', name: 'Open from 8' })
    // A day after the price: not yet 30 days old today.
    expect(noted?.result).toBeNull()
    await at('2027-02-20T08:00:00Z')
    const later = await list()
    expect(later.find((c) => c.noteId === id)?.result).toMatchObject({
      measure: 'sales',
      against: 'nothing',
      others: 2,
    })
    expect(later.find((c) => c.kind === 'joined')).toMatchObject({ name: 'Ravi' })

    await co.owner.call(insightsApi.removeChange, { params: { id } })
    expect((await list()).some((c) => c.noteId === id)).toBe(false)
  })

  it('keeps it from a waiter, and costs from whoever may not see them', async () => {
    const waiter = await t.person(co, 'waiter')
    await expect(waiter.call(insightsApi.changes, { query: {} })).rejects.toMatchObject({ code: 'forbidden' })
    await expect(
      waiter.call(insightsApi.noteChange, {
        params: { id: newId() },
        body: { kind: 'other', title: 'No', day: DAY, branchId: null },
      }),
    ).rejects.toMatchObject({ code: 'forbidden' })
    const other = await t.company()
    expect(await other.owner.call(insightsApi.changes, { query: {} })).toEqual([])
  })
})
