/** A day of a group: 12 branches, 3 brands and one central kitchen, through the screens head office uses. */
import { writeFileSync } from 'node:fs'
import { catalogApi, groupsApi, identityApi, stockApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

/** Set MF_LOOK to a folder to keep pictures and timings, and look at them. */
const look = process.env.MF_LOOK

test('an owner of twelve branches runs the day from head office', async ({ page }) => {
  test.setTimeout(120_000)
  const company = await signUp(page)
  const { menu } = await stockVenue(company)
  for (const name of ['Smash Burger Co', 'Green Bowl']) {
    await api(page.request, identityApi.saveBrand, { params: { id: crypto.randomUUID() }, body: { name } })
  }
  const emirates = ['DXB', 'AUH', 'SHJ'] as const
  for (let i = 2; i <= 12; i += 1) {
    await api(page.request, identityApi.createBranch, {
      body: {
        name: i === 12 ? 'Central kitchen' : `Branch ${i} ${['Mall', 'Marina', 'Downtown'][i % 3]}`,
        emirate: emirates[i % 3] ?? 'DXB',
        venueTypes: ['restaurant'],
      },
    })
  }
  const { branches } = await api(page.request, identityApi.me)
  expect(branches).toHaveLength(12)
  const kitchen = branches.find((b) => b.name === 'Central kitchen')?.id ?? ''
  const shops = branches.filter((b) => b.id !== kitchen)

  await api(page.request, groupsApi.setKitchen, { body: { kitchenBranchId: kitchen } })
  await api(page.request, stockApi.importRows, {
    body: { rows: [{ name: 'Burger sauce', unit: 'kg', openingQty: 100, openingPrice: 12 }] },
    branchId: kitchen,
  })
  const sauce = (await api(page.request, stockApi.list, { branchId: kitchen })).find(
    (r) => r.name === 'Burger sauce',
  )
  const itemId = crypto.randomUUID()
  await api(page.request, groupsApi.saveItem, {
    params: { id: itemId },
    body: {
      name: 'Burger sauce',
      unit: 'kg',
      transferPriceFils: 1_500,
      ingredientId: sauce?.id,
      unitQty: 1_000_000,
    },
  })
  const today =
    (await api(page.request, groupsApi.kitchen, { branchId: kitchen })) &&
    new Date().toISOString().slice(0, 10)
  for (const shop of shops) {
    await api(page.request, groupsApi.order, {
      params: { id: crypto.randomUUID() },
      body: { needDay: today, lines: [{ itemId, qty: 2_000 }] },
      branchId: shop.id,
    })
  }
  for (const shop of shops.slice(-3)) {
    await api(page.request, groupsApi.saveFranchise, {
      body: { branchId: shop.id, royaltyBp: 600, marketingBp: 200, minimumFils: 0, active: true },
    })
  }

  const timings: Record<string, number> = {}
  const visit = async (label: string, path: string, ready: () => Promise<unknown>) => {
    const from = Date.now()
    await page.goto(path)
    await ready()
    timings[label] = Date.now() - from
    await expectGoodPage(page)
    if (look) await page.screenshot({ path: `${look}/group-${label}.png`, fullPage: true })
  }
  const heading = (name: string) => () => expect(page.getByRole('heading', { name }).first()).toBeVisible()

  await visit('home', '/', async () => expect(page.getByTestId('today')).toBeVisible({ timeout: 30_000 }))
  // The central kitchen's morning: eleven orders and what to make.
  await page.evaluate((id) => localStorage.setItem('mf.branch', id), kitchen)
  await visit('kitchen', '/kitchen-orders', async () =>
    expect(page.getByRole('button', { name: 'Mark as sent' })).toHaveCount(11),
  )
  // One press sends the whole morning, once somebody has said yes.
  await page.goto('/kitchen-orders')
  await page.getByRole('button', { name: 'Send all 11 as asked' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Mark as sent' }).click()
  await expect(page.getByRole('button', { name: 'Mark as sent' })).toHaveCount(0)
  await visit('stock-all', '/head-office?tab=stock', async () =>
    expect(page.getByText(/On the shelves/)).toBeVisible(),
  )
  await visit('groups', '/head-office', heading('Head office'))
  await visit('franchise', '/money/franchise', async () =>
    expect(page.getByRole('heading').first()).toBeVisible(),
  )
  await visit('reports', '/reports', heading('Reports'))
  await visit('company', '/settings/company', async () =>
    expect(page.getByRole('main').getByText('Branch 11', { exact: false }).first()).toBeVisible(),
  )
  await visit('people', '/settings/people', heading('People'))
  await visit('menu', '/menu/items', async () => expect(page.getByText('Margherita').first()).toBeVisible())
  await visit('profit', '/money/profit', async () => expect(page.getByRole('heading').first()).toBeVisible())
  if (look) writeFileSync(`${look}/group-timings.json`, JSON.stringify(timings, null, 2))
  expect(menu.items.margherita).toBeTruthy()
  // Nothing an owner opens all day may keep them waiting.
  expect(Object.entries(timings).filter(([, ms]) => ms > 5_000)).toEqual([])
  expect((await api(page.request, catalogApi.listPriceRules, {})).length).toBe(0)
})
