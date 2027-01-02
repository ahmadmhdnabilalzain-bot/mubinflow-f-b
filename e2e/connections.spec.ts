import { expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

test('an owner sees every account, how it stands and where to find it', async ({ page }) => {
  await signUp(page)
  await page.goto('/setup')
  await page.locator('#step-connections').click()
  await page.getByRole('link', { name: 'Open connections' }).click()
  const whatsapp = page.getByRole('region', { name: 'WhatsApp' })
  await expect(whatsapp).toContainText('Not connected')
  await whatsapp.getByText('How to get it and what happens without it').click()
  await expect(whatsapp).toContainText('permanent token')
  await expectGoodPage(page)
  await whatsapp.getByRole('link', { name: 'Set up' }).click()
  await expect(page).toHaveURL(/settings\/messages/)

  await useArabic(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/settings/connections')
  await expect(page.getByRole('heading', { name: 'الاتصالات', level: 1 })).toBeVisible()
  await expectGoodPage(page)
})
