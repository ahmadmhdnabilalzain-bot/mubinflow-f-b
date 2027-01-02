import {
  guestOrderingApi,
  identityApi,
  insightsApi,
  ledgerApi,
  orderingApi,
  paymentsApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { shopVisitor } from './guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { type SeededMenu, seedMenu } from './menu-fixture.ts'
import { counterOrder, giveTrn } from './payments-fixture.ts'

let t: TestApp
let co: TestCompany
let first: SeededMenu
let second: SeededMenu
const burgers = crypto.randomUUID()

beforeAll(async () => {
  t = await createTestApp()
  co = await t.company({ venueTypes: ['cloud_kitchen'] })
  await giveTrn(co)
  first = await seedMenu(t, co)
  await co.owner.call(identityApi.saveBrand, { params: { id: burgers }, body: { name: 'Burger Yard' } })
  second = await seedMenu(t, co, burgers)
})
afterAll(() => t.close())

it('names the brand on the kitchen ticket and keeps each brand’s sales apart', async () => {
  const own = await counterOrder(co.owner, [{ menuItemId: first.items.margherita, qty: 1_000 }])
  const other = await counterOrder(co.owner, [{ menuItemId: second.items.margherita, qty: 2_000 }])
  const { tickets } = await co.owner.call(orderingApi.kitchen, { query: {} })
  const brands = (await co.owner.call(identityApi.me)).brands
  const mine = brands.find((b) => b.id !== burgers)?.name
  expect(tickets.find((x) => x.orderId === own.order.id)?.brand).toBe(mine)
  expect(tickets.find((x) => x.orderId === other.order.id)?.brand).toBe('Burger Yard')

  await co.owner.call(paymentsApi.openShift, { body: { drawer: 'Counter', floatFils: 0 } })
  for (const sale of [own, other]) {
    await co.owner.call(paymentsApi.pay, {
      params: { id: sale.checkId },
      body: {
        paymentId: crypto.randomUUID(),
        method: 'cash',
        amountFils: sale.totalFils,
        tenderedFils: sale.totalFils,
      },
    })
  }
  await t.drainEvents()
  const sales = async (brandId: string) => {
    const { periods } = await co.owner.call(ledgerApi.profitNow, { query: { brandId } })
    return periods.find((p) => p.period === 'today')?.current.salesFils ?? 0
  }
  const [a, b] = [await sales(brands.find((x) => x.id !== burgers)?.id ?? ''), await sales(burgers)]
  expect(a).toBeGreaterThan(0)
  // Each bill rounds its VAT by itself.
  expect(Math.abs(b - 2 * a)).toBeLessThanOrEqual(1)

  const today = t.clock.now().toISOString().slice(0, 10)
  const report = await co.owner.call(insightsApi.report, {
    params: { report: 'brands' },
    query: { from: today, to: today },
  })
  expect(report.rows.map((row) => row.name).sort()).toEqual([mine, 'Burger Yard'].sort())
})

it('gives each brand a shop page with its own name and menu', async () => {
  await co.owner.call(guestOrderingApi.saveShop, { body: { enabled: true } })
  const page = async (brand?: string) => {
    const info = await t.anonymous().call(guestOrderingApi.shopInfo, {
      params: { branchId: co.branchId },
      query: brand ? { brand } : {},
    })
    const guest = await shopVisitor(t, co.branchId)
    const menu = await guest.call(guestOrderingApi.menu, { query: brand ? { brand } : {} })
    return { name: info.name, dishes: menu.items.map((item) => item.id) }
  }
  const burger = await page(burgers)
  expect(burger.name).toBe('Burger Yard')
  expect(burger.dishes).toContain(second.items.margherita)
  expect(burger.dishes).not.toContain(first.items.margherita)
  // The kitchen's own page still offers everything.
  expect((await page()).dishes).toEqual(
    expect.arrayContaining([first.items.margherita, second.items.margherita]),
  )
})
