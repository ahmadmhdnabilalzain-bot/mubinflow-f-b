import { orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { SYSTEM_ACTOR } from '../../platform/actor.ts'
import { applyPayment, settleShort } from './index.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
})
afterAll(() => t.close())

describe('writing off what was not paid', () => {
  it('announces the discount with who gave it and why', async () => {
    const manager = await t.person(company, 'manager', { name: 'Mansour' })
    const order = await company.owner.call(orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables.T1] },
    })
    const view = await company.owner.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: menu.items.latte, qty: 2_000 }], send: true },
    })
    const checkId = view.checks[0]?.id ?? ''
    await t.as(company, (ctx) =>
      applyPayment(ctx, checkId, {
        paymentId: crypto.randomUUID(),
        method: 'card',
        amountFils: 1_000,
        tipFils: 0,
      }),
    )
    await t.as(company, (ctx) => settleShort(ctx, checkId, 'Walk-out'), {
      ...SYSTEM_ACTOR,
      kind: 'user',
      id: manager.userId,
      name: 'Mansour',
    })
    const given = await t.as(company, (ctx) =>
      ctx.tx
        .selectFrom('platform.event')
        .select('payload')
        .where('type', '=', 'ordering.discount_given')
        .execute(),
    )
    expect(given.map((e) => e.payload)).toMatchObject([
      { orderId: order.id, reason: 'Walk-out', byName: 'Mansour', kind: 'amount', approvedByName: null },
    ])
  })
})
