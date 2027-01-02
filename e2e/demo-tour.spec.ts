import { expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { newSeller, signInToConsole } from './support/seller.ts'

test('the tour: a manager walks their ten steps and sees what a guest sees', async ({ page }) => {
  const { branchId } = await signUp(page)
  await page.goto('/guide')
  await page.getByLabel('Guide for').selectOption('manager')
  await expect(page.getByRole('heading', { name: '3. Plan the week' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Show me Book a table', exact: true })).toHaveAttribute(
    'href',
    `/book/${branchId}`,
  )
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Start here' }).click()
  const guide = page.getByRole('complementary', { name: 'Guide' })
  for (let step = 1; step < 10; step += 1) {
    await expect(guide).toContainText(`Step ${step} of 10`)
    await guide.getByRole('button', { name: 'Next step' }).click()
  }
  await guide.getByRole('button', { name: 'Finish' }).click()
  await expect(guide).toHaveCount(0)

  await page.setViewportSize({ width: 390, height: 844 })
  await useArabic(page)
  await page.goto('/guide')
  await expect(page.getByRole('heading', { name: 'ما يراه ضيوفكم' })).toBeVisible()
  await expectGoodPage(page)
})

test('the console lists the demo venues and says why none is made here', async ({ page }) => {
  await signInToConsole(page, await newSeller())
  await page.goto('/operator/demos')
  await expect(page.getByRole('heading', { name: 'Demo venues', level: 1 })).toBeVisible()
  await expect(page.getByText('serves real companies', { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Make Bakery' })).toBeDisabled()
  await expectGoodPage(page)
  await useArabic(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await expect(page.getByRole('heading', { name: 'منشآت العرض', level: 1 })).toBeVisible()
  await expectGoodPage(page)
})
