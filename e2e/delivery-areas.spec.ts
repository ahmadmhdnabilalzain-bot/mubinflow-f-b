import { guestOrderingApi } from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const PHONE = { width: 390, height: 844 }
const look = async (page: Page, name: string) => {
  if (process.env.MF_LOOK)
    await page.screenshot({ path: `${process.env.MF_LOOK}/${name}.png`, fullPage: true })
}

test('the owner draws an area and a guest inside it is reached by their location', async ({
  page,
  browser,
}) => {
  const errors: string[] = []
  const company = await signUp(page)
  await stockVenue(company)
  await page.goto('/settings/guest-ordering')
  await page.getByRole('switch', { name: 'Take orders online' }).click()
  await page.getByRole('switch', { name: 'Delivery', exact: true }).click()
  await page.getByLabel('Where the branch is: Latitude').fill('25.0805')
  await page.getByLabel('Where the branch is: Longitude').fill('55.1403')
  await page.getByRole('button', { name: 'Add an area' }).click()
  await page.getByLabel('Area', { exact: true }).fill('Marina')
  await page.getByLabel('Who is in this area').selectOption('outline')
  // Four corners around the branch.
  const drawing = page.getByRole('img', { name: 'Drawing of the area' })
  await drawing.scrollIntoViewIfNeeded()
  const box = await drawing.boundingBox()
  for (const [x, y] of [
    [0.25, 0.25],
    [0.75, 0.25],
    [0.75, 0.75],
    [0.25, 0.75],
  ]) {
    await drawing.click({ position: { x: (box?.width ?? 0) * (x ?? 0), y: (box?.height ?? 0) * (y ?? 0) } })
  }
  await expect(page.getByText('4 corners')).toBeVisible()
  await expectGoodPage(page)
  await look(page, 'en-desktop-areas')
  await page.getByRole('button', { name: 'Save', exact: true }).last().click()
  await expect(page.getByRole('img', { name: 'QR code of your online shop' })).toBeVisible()
  const saved = await api(page.request, guestOrderingApi.getShop, { branchId: company.branchId })
  expect(saved.zones[0]?.outline).toHaveLength(4)

  const context = await browser.newContext({
    viewport: PHONE,
    locale: 'ar-AE',
    permissions: ['geolocation'],
    geolocation: { latitude: 25.081, longitude: 55.141 },
  })
  const guest = await context.newPage()
  guest.on('pageerror', (e) => errors.push(String(e)))
  await guest.goto(`/order/${company.branchId}`)
  await guest.getByRole('button', { name: /لاتيه/ }).click()
  const dialog = guest.getByRole('dialog')
  await dialog.getByRole('button', { name: /^أضف/ }).click()
  await guest.getByRole('button', { name: /طلبك/ }).last().click()
  await dialog.getByRole('button', { name: 'توصيل', exact: true }).click()
  await dialog.getByRole('button', { name: 'استخدموا موقعي' }).click()
  await expect(dialog.getByText('نوصل إليكم: Marina.')).toBeVisible()
  await dialog.getByRole('button', { name: 'استخدموا موقعي' }).scrollIntoViewIfNeeded()
  await look(guest, 'ar-phone-location')
  await expectGoodPage(guest)

  await useArabic(page)
  await page.reload()
  await page.setViewportSize(PHONE)
  await expect(page.getByRole('img', { name: 'رسم المنطقة' })).toBeVisible()
  await expectGoodPage(page)
  expect(errors).toEqual([])
})
