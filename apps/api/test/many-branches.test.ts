import { identityApi, manyBranchesApi, orderingApi, stockApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { type SeededMenu, seedMenu } from './menu-fixture.ts'

const id = () => crypto.randomUUID()
let t: TestApp
let co: TestCompany
let menu: SeededMenu
let second: string

beforeAll(async () => {
  t = await createTestApp()
  co = await t.company()
  menu = await seedMenu(t, co)
  second = id()
  await co.owner.call(identityApi.createBranch, {
    body: { name: 'Second', emirate: 'SHJ', venueTypes: ['restaurant'] },
  })
  second = (await co.owner.call(identityApi.me)).branches.find((b) => b.name === 'Second')?.id ?? ''
})
afterAll(() => t.close())

const priceIn = async (branchId: string) => {
  const order = await co.owner.call(orderingApi.openOrder, { body: { channel: 'counter' }, branchId })
  const full = await co.owner.call(orderingApi.addLines, {
    params: { id: order.id },
    body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: false },
    branchId,
  })
  return full.lines[0]?.unitPriceFils
}

describe('a company with several branches', () => {
  it('changes prices for a group from a day on, and takes them back', async () => {
    const groupId = id()
    await co.owner.call(manyBranchesApi.saveBranchGroup, {
      params: { id: groupId },
      body: { name: 'Northern Emirates', branchIds: [second] },
    })
    const before = await priceIn(second)
    const rolloutId = id()
    const plan = (rid: string, startsOn: string) =>
      co.owner.call(manyBranchesApi.planRollout, {
        params: { id: rid },
        body: {
          name: 'Spring',
          branchIds: [second],
          startsOn,
          prices: [{ menuItemId: menu.items.latte, priceFils: 2_500 }],
        },
      })
    await plan(rolloutId, '2027-01-03')
    expect(await priceIn(second)).toBe(before)
    await expect(plan(id(), '2027-01-03')).rejects.toMatchObject({ code: 'rollout_overlaps' })
    t.clock.set('2027-01-03T03:00:00Z')
    await t.app.worker.runDueSchedules()
    await t.drainEvents()
    expect(await priceIn(second)).toBe(2_500)
    expect(await priceIn(co.branchId)).toBe(before)
    await co.owner.call(manyBranchesApi.endRollout, { params: { id: rolloutId } })
    expect(await priceIn(second)).toBe(before)
  })

  it('makes an area manager of every branch of a group', async () => {
    const person = await t.person(co, 'waiter')
    const groupId = id()
    await co.owner.call(manyBranchesApi.saveBranchGroup, {
      params: { id: groupId },
      body: { name: 'Both', branchIds: [co.branchId, second] },
    })
    await co.owner.call(manyBranchesApi.setAreaManager, {
      params: { id: groupId },
      body: { userId: person.userId },
    })
    const users = await co.owner.call(identityApi.listUsers)
    const roles = users.find((u) => u.id === person.userId)?.roles ?? []
    expect(
      roles
        .filter((r) => r.builtinRole === 'manager')
        .map((r) => r.branchId)
        .sort(),
    ).toEqual([co.branchId, second].sort())
  })

  it('scores a franchise visit', async () => {
    const questions = await co.owner.call(manyBranchesApi.auditQuestions)
    await co.owner.call(manyBranchesApi.addAudit, {
      params: { id: id() },
      body: {
        branchId: second,
        visitedOn: '2027-01-03',
        answers: questions.map((q, i) => ({ ...q, ok: i < 6 })),
        note: 'Signs need work',
      },
    })
    const [visit] = await co.owner.call(manyBranchesApi.audits)
    expect(visit).toMatchObject({ branchId: second, scoreBp: 7_500 })
  })

  it('puts the stock of both branches side by side', async () => {
    for (const [branchId, openingQty] of [
      [co.branchId, 5],
      [second, 2],
    ] as const) {
      await co.owner.call(stockApi.importRows, {
        body: { rows: [{ name: 'Coffee beans', unit: 'kg', openingQty, openingPrice: 100 }] },
        branchId,
      })
    }
    const stock = await co.owner.call(manyBranchesApi.stock, {
      query: { from: '2027-01-01', to: '2027-01-31' },
    })
    const beans = stock.ingredients.find((i) => i.name === 'Coffee beans')
    expect(beans?.onHand.map((o) => [o.branchId, o.qty]).sort()).toEqual(
      [
        [co.branchId, 5_000_000],
        [second, 2_000_000],
      ].sort(),
    )
    expect(stock.branches.map((b) => b.worthFils).sort((a, b) => a - b)).toEqual([20_000, 50_000])
    expect(beans?.onHand).toHaveLength(2)
  })
})
