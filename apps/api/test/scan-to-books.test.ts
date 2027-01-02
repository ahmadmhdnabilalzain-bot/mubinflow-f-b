import { guestOrderingApi as api, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { seedTables } from './floor-fixture.ts'
import { phoneAt } from './guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { type SeededMenu, seedMenu } from './menu-fixture.ts'
import { books, giveTrn, payOnline, useTestGateway } from './payments-fixture.ts'

/** A table served by phone only, followed from the scan to the books. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
  await giveTrn(company)
  await useTestGateway(company)
  await company.owner.call(api.saveSettings, { body: { defaultMode: 'pay' } })
})
afterAll(() => t.close())

it('scan, order, pay on the phone: one invoice with no staff name, and books that add up', async () => {
  const guest = await phoneAt(t, company, tables.T1)
  await guest.call(api.send, {
    body: {
      lines: [
        {
          menuItemId: menu.items.margherita,
          qty: 2_000,
          options: [{ optionId: menu.options.Regular ?? '' }],
        },
        { menuItemId: menu.items.latte, qty: 1_000, options: [{ optionId: menu.options['Full fat'] ?? '' }] },
      ],
    },
  })
  const started = await guest.call(api.pay, { body: { pay: { what: 'all' }, tipFils: 700, language: 'en' } })
  await payOnline(t, started.payUrl)
  await t.drainEvents()

  const paid = await guest.call(api.payment, { params: { id: started.paymentId } })
  expect(paid).toMatchObject({ state: 'paid', amountFils: 11_000, tipFils: 700 })
  const receipt = await t.anonymous().call(api.receipt, { params: { token: paid.receiptToken ?? '' } })
  expect(receipt).toMatchObject({ tableName: 'T1' })
  // Nobody served this table, and nothing minds.
  const invoices = await t.as(company, (ctx) =>
    ctx.tx.selectFrom('tax.invoice').select(['channel', 'staffId']).execute(),
  )
  expect(invoices).toEqual([{ channel: 'table_qr', staffId: null }])
  expect(receipt.totals.totalFils).toBe(11_000)

  // The table is free again, without anybody having touched a till.
  expect((await company.owner.call(orderingApi.board)).orders).toEqual([])
  const day = '2027-01-01'

  // 110.00 with 5% VAT inside it, and 7.00 of tip held for the staff.
  const accounts = await books(company, day)
  const vat = 524
  expect(Object.values(accounts).reduce((s, fils) => s + fils, 0)).toBe(0)
  expect(accounts['VAT collected on sales']).toBe(-vat)
  // Two pizzas are food, the coffee is a drink.
  expect(accounts['Food sales']).toBe(-8_571)
  const { 'Food sales': food, 'VAT collected on sales': tax, ...rest } = accounts
  const drinks = Object.entries(rest).filter(([name]) => name.endsWith('sales'))
  expect(-((food ?? 0) + (tax ?? 0) + drinks.reduce((s, [, fils]) => s + fils, 0))).toBe(11_000)
  expect(Object.values(accounts)).toContain(11_700)
})
