import { catalogApi, identityApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

test('a screen is paired, put on a menu board and follows what runs out', async ({ page, browser }) => {
  const company = await signUp(page)
  const { menu } = await stockVenue(company)
  const { pairingCode } = await api(page.request, identityApi.createDevice, {
    body: { name: 'Wall screen', kind: 'menu_board' },
    branchId: company.branchId,
  })
  await page.goto('/settings/menu-boards')
  const form = page.getByRole('form', { name: 'New menu board' })
  await form.getByLabel('Name').fill('Counter')
  await form.getByLabel('Wall screen').check()
  await form.getByRole('button', { name: 'Save board' }).click()
  await expect(page.getByText('Wall screen', { exact: true }).first()).toBeVisible()
  await expectGoodPage(page)

  const screen = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage()
  await screen.goto('/menu-board')
  await expect(screen.getByText('This screen is not connected yet.')).toBeVisible()
  await screen.getByRole('link', { name: /Connect/ }).click()
  await screen.getByLabel('Pairing code').fill(pairingCode)
  await screen.getByRole('button', { name: 'Connect' }).click()
  // The device page sends a menu board on to the board itself.
  await expect(screen).toHaveURL(/menu-board$/)
  const latte = screen.getByRole('listitem').filter({ hasText: 'Latte' })
  await expect(latte).toBeVisible()
  await expectGoodPage(screen)
  await api(page.request, catalogApi.setAvailability, {
    body: { itemId: menu.items.latte, action: 'sold_out', for: 'today' },
    branchId: company.branchId,
  })
  await expect(latte).toContainText('Sold out')
  // Set MF_LOOK to a folder to keep a picture of the board and look at it.
  if (process.env.MF_LOOK) await screen.screenshot({ path: `${process.env.MF_LOOK}/menu-board.png` })
})

test('menu boards in Arabic', async ({ page }) => {
  await useArabic(page)
  await signUp(page)
  await page.goto('/settings/menu-boards')
  await expect(page.getByRole('heading', { name: 'شاشات قائمة الطعام' }).first()).toBeVisible()
  await expectGoodPage(page)
})
