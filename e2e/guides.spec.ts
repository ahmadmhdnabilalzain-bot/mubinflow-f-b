import { expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

test('a new owner follows the guide from page to page, in both languages', async ({ page }) => {
  await signUp(page)
  await page.goto('/guide')
  await expect(page.getByLabel('Guide for')).toHaveValue('owner')
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Start here' }).click()
  const guide = page.getByRole('complementary', { name: 'Guide' })
  await expect(guide).toContainText('Step 1 of 10')
  await guide.getByRole('button', { name: 'Next step' }).click()
  await expect(page).toHaveURL(/\/settings\/company$/)
  await expect(guide).toContainText('Check your company details')
  // It stays beside the page over a reload, until it is closed.
  await page.reload()
  await expect(guide).toContainText('Step 2 of 10')
  await expectGoodPage(page)
  await guide.getByRole('button', { name: 'Close guide' }).click()
  await expect(guide).toBeHidden()

  await useArabic(page)
  await page.setViewportSize({ width: 390, height: 844 })
  // Reached from the home page by everyone, waiters and cooks too.
  await page.goto('/')
  await page.getByRole('link', { name: 'خطواتك العشر الأولى' }).click()
  await page.getByLabel('دليل').selectOption('kitchen')
  await page.getByRole('button', { name: 'ابدأ من هنا' }).click()
  await expect(page).toHaveURL(/\/pos\/kitchen$/)
  await expect(page.getByRole('complementary', { name: 'الدليل' })).toContainText('اقرأ شاشتك')
  await expectGoodPage(page)
})
