import { expect, expectGoodPage, openFromMenu, signUp, test, useArabic } from './support/fixtures.ts'

const PHONE = { width: 390, height: 844 }

test('a manager finds what to do when something goes wrong, in both languages', async ({ page }) => {
  await signUp(page)
  await page.goto('/')
  await openFromMenu(page, 'Settings', 'If something goes wrong')
  await expect(page.getByRole('heading', { name: 'If something goes wrong' })).toBeVisible()
  await expectGoodPage(page)
  await page.screenshot({ path: '.data/shots/emergency-en.png', fullPage: true })
  // Each step leads to where it is done.
  await page.getByRole('link', { name: 'Open' }).first().click()
  await expect(page.getByRole('heading', { name: 'Tills and screens' })).toBeVisible()
  await page.setViewportSize(PHONE)
  await useArabic(page)
  await page.goto('/settings/emergency')
  await expect(page.getByRole('heading', { name: 'إذا حدث خطأ أمني' })).toBeVisible()
  await expectGoodPage(page)
  await page.screenshot({ path: '.data/shots/emergency-ar.png', fullPage: true })
})
