import { expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

// Somebody who has never read the help.
test.use({ storageState: { cookies: [], origins: [] } })

test('explains a page the first time, and again from the question mark', async ({ page }) => {
  await signUp(page)
  await page.goto('/menu/menus')
  const help = page.getByRole('complementary', { name: 'About this page' })
  await expect(help).toContainText('First step: Create one menu')
  await expectGoodPage(page)

  await page.reload()
  await expect(page.getByRole('heading', { name: 'Menus' })).toBeVisible()
  await expect(help).toBeHidden()
  await page.getByRole('button', { name: 'Help with this page' }).click()
  await expect(help).toBeVisible()
  await help.getByRole('button', { name: 'Close help' }).click()
  await expect(help).toBeHidden()

  // Every page has its own.
  await page.goto('/menu/items')
  await expect(help).toContainText('Everything you sell')
})

test('explains the till screens in Arabic', async ({ page }) => {
  await useArabic(page)
  await signUp(page)
  await page.goto('/pos/till')
  const help = page.getByRole('complementary', { name: 'عن هذه الصفحة' })
  await expect(help).toContainText('الخطوة الأولى: افتح ورديتك.')
  await expectGoodPage(page)
  await help.getByRole('button', { name: 'إغلاق المساعدة' }).click()
  await expect(help).toBeHidden()
  await page.getByRole('button', { name: 'مساعدة في هذه الصفحة' }).click()
  await expect(help).toBeVisible()
})
