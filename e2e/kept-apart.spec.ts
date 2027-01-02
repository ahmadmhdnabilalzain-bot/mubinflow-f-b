import { complianceApi, floorApi, stockApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

const BAR = { venueTypes: ['restaurant' as const], alcoholLicensed: true }

test('an owner marks the licensed area, limits alcohol to it and gives pork its own store', async ({
  page,
}) => {
  const { branchId } = await signUp(page, BAR)

  await api(page.request, floorApi.quickSetup, {
    branchId,
    body: { areas: [{ name: 'Lounge', count: 2, seats: 4 }] },
  })
  await page.goto('/floor')
  await page.getByRole('button', { name: 'Change area' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByText('Covered by the liquor licence').click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  const floor = await api(page.request, floorApi.getPlan, { branchId })
  expect(floor.areas).toMatchObject([{ name: 'Lounge', licensed: true }])

  await page.goto('/compliance/alcohol')
  await page.getByRole('switch', { name: /Serve alcohol only in the marked areas/ }).click()
  await page.getByRole('button', { name: 'Save' }).first().click()
  await expect
    .poll(async () => (await api(page.request, complianceApi.serving, { branchId })).settings)
    .toMatchObject({ alcoholLicensedAreasOnly: true })

  await page.goto('/stock')
  await page.getByRole('button', { name: 'Storage places' }).click()
  await dialog.getByLabel('Keeps').selectOption('pork')
  await expect
    .poll(async () => (await api(page.request, stockApi.places, { branchId }))[0]?.keeps)
    .toBe('pork')
  await expectGoodPage(page)
})

test('the same settings read in Arabic on a phone', async ({ page }) => {
  await useArabic(page)
  await signUp(page, BAR)
  await page.setViewportSize({ width: 390, height: 844 })
  for (const path of ['/compliance/alcohol', '/stock']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expectGoodPage(page)
  }
})
