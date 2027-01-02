import { expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

test('the tour: a manager walks their ten steps and sees what a guest sees', async ({ page }) => {
  const { branchId } = await signUp(page)
  await page.goto('/guide')
  await page.getByLabel('Guide for').selectOption('manager')
  await expect(page.getByRole('heading', { name: '3. Plan the week' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Show me Book a table' })).toHaveAttribute(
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
