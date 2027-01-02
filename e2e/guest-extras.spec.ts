import { catalogApi, floorApi } from '@mubinflow/contracts'
import type { Browser, Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

/** The small things a guest meets on their own phone: docs/EXTRAS.md, part of the guest. */

const PHONE = { width: 390, height: 844 }

async function venue(page: Page) {
  const company = await signUp(page)
  const { menu, tables } = await stockVenue(company)
  const cards = await api(page.request, floorApi.qrCards, { branchId: company.branchId })
  const address = (table: string | undefined) =>
    new URL(cards.find((c) => c.tableId === table)?.url ?? '').pathname
  return { company, menu, tables, address }
}

async function phone(browser: Browser, arabic = false) {
  const page = await (await browser.newContext({ viewport: PHONE })).newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  if (arabic) await useArabic(page)
  return { page, errors }
}

const dish = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name}`) })
const dialog = (page: Page) => page.getByRole('dialog')
const contains = (page: Page) => dialog(page).getByTestId('contains')

test('building a dish changes its price, calories and allergens at once', async ({ page, browser }) => {
  const { company, menu, tables, address } = await venue(page)
  const detail = await api(page.request, catalogApi.getItem, {
    branchId: company.branchId,
    params: { id: menu.items.margherita },
  })
  await api(page.request, catalogApi.updateItem, {
    branchId: company.branchId,
    params: { id: menu.items.margherita },
    body: { ...detail, calories: 800 } as never,
  })
  const groups = await api(page.request, catalogApi.listGroups, { branchId: company.branchId })
  const calories: Record<string, number> = { 'Extra cheese': 120, 'Cashew pesto': 90, 'No onion': -15 }
  for (const { id, usedBy: _, ...group } of groups) {
    await api(page.request, catalogApi.saveGroup, {
      branchId: company.branchId,
      params: { id },
      body: { ...group, options: group.options.map((o) => ({ ...o, calories: calories[o.name] ?? null })) },
    })
  }

  // The owner sees the figure in the editor they typed it in.
  await page.goto('/menu/options')
  await page.getByRole('button', { name: /^Leave out/ }).click()
  await page.getByText('More').first().click()
  await expect(page.getByLabel('Calories of option 1')).toHaveValue('-15')
  await expectGoodPage(page)

  const guest = await phone(browser)
  await guest.page.goto(address(tables.T1))
  await dish(guest.page, 'Margherita').click()
  const add = dialog(guest.page).getByRole('button', { name: /^Add/ })
  await expect(add).toHaveText(/AED\s45\.00/)
  await expect(contains(guest.page)).toHaveText(/Contains: Gluten, Milk.*800\skcal/)
  await dialog(guest.page)
    .getByRole('button', { name: /^Cashew pesto/ })
    .click()
  await expect(add).toHaveText(/AED\s54\.00/)
  await expect(contains(guest.page)).toHaveText(/Nuts.*890\skcal/)
  await dialog(guest.page).getByRole('button', { name: 'No onion' }).click()
  await expect(contains(guest.page)).toHaveText(/875\skcal/)
  await expectGoodPage(guest.page)

  const arabic = await phone(browser, true)
  await arabic.page.goto(address(tables.T2))
  await dish(arabic.page, 'مارغريتا').click()
  await expect(contains(arabic.page)).toContainText('800')
  await expectGoodPage(arabic.page)
  expect([...guest.errors, ...arabic.errors]).toEqual([])
})
