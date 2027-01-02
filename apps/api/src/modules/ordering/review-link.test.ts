import { guestOrderingApi as api, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { phoneAt } from '../../../test/guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { applyPayment } from './index.ts'

/** Our own question first, then the way to the public review page (7.7.9). */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>
const url = 'https://reviews.example.com/palm-kitchen'

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
})
afterAll(() => t.close())

const settings = (change: Record<string, unknown>) =>
  company.owner.call(api.saveSettings, {
    body: { tableCheck: 'none', defaultMode: 'order', areaModes: {}, callWaiter: true, ...change },
  })

/** A visit that is over: ordered from the table, then paid. */
async function visit(table: string) {
  const guest = await phoneAt(t, company, table)
  await guest.call(api.send, {
    body: {
      lines: [
        { menuItemId: menu.items.latte, qty: 1_000, options: [{ optionId: menu.options['Full fat'] ?? '' }] },
      ],
    },
  })
  const found = (await company.owner.call(orderingApi.board)).orders.find((o) => o.tableIds.includes(table))
  const order = await company.owner.call(orderingApi.order, { params: { id: found?.id ?? '' } })
  for (const check of order.checks) {
    await t.as(company, (ctx) =>
      applyPayment(ctx, check.id, {
        paymentId: crypto.randomUUID(),
        method: 'cash',
        amountFils: check.openFils,
        tipFils: 0,
      }),
    )
  }
  return guest
}

describe('the public review page', () => {
  it('is offered after the guest has told us, to everybody unless the venue says otherwise', async () => {
    await settings({ reviewUrl: url })
    const unhappy = await visit(tables.T1 ?? '')
    expect(await unhappy.call(api.rate, { body: { rating: 2 } })).toEqual({ ok: true, reviewUrl: url })
  })

  it('can be kept for those who were pleased', async () => {
    await settings({ reviewUrl: url, reviewFor: 'happy' })
    const unhappy = await visit(tables.T2 ?? '')
    expect(await unhappy.call(api.rate, { body: { rating: 3 } })).toEqual({ ok: true, reviewUrl: null })
    const happy = await visit(tables.T3 ?? '')
    expect(await happy.call(api.rate, { body: { rating: 5 } })).toEqual({ ok: true, reviewUrl: url })
  })

  it('has to be a secure web address', async () => {
    await expect(settings({ reviewUrl: 'javascript:alert(1)' })).rejects.toMatchObject({ status: 422 })
  })
})
