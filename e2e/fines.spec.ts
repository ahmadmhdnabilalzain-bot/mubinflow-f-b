import { finesApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

const day = (offset = 0) => new Date(Date.now() + (4 + offset * 24) * 3_600_000).toISOString().slice(0, 10)

test('a fine is written down, paid once and kept with what stops the next one', async ({ page }) => {
  await signUp(page)
  await page.goto('/compliance/fines')
  await expect(page.getByText('No fines', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Add a fine' }).first().click()
  const form = page.getByRole('dialog')
  await form.getByLabel('Who imposed it').fill('Dubai Municipality')
  await form.getByLabel('Notice number').fill('FN-9')
  await form.getByLabel('What it is for').fill('Food not covered')
  await form.getByLabel('Amount').fill('2000')
  await form.getByLabel('Last day to pay').fill(day(20))
  await form.getByLabel('Last day to object').fill(day(5))
  await form.getByRole('button', { name: 'Save the fine' }).click()
  await expect(
    page.getByRole('row', { name: /Food not covered.*Object or pay, 5 days left.*To pay/ }),
  ).toBeVisible()

  await page.getByRole('button', { name: /Food not covered/ }).click()
  const panel = page.getByRole('dialog')
  await panel.getByLabel('What stops the next one').fill('Lids for every box, checked at closing')
  await panel.getByRole('button', { name: 'Save days and plan' }).click()
  await panel.getByRole('button', { name: 'Payment', exact: true }).click()
  const pay = page.getByRole('dialog', { name: 'Payment' })
  await expect(pay.getByLabel('Amount')).toHaveValue('2000.00')
  await pay.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(panel.getByText('Paid', { exact: true }).first()).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Payment', exact: true })).toHaveCount(0)
  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('row', { name: /Food not covered.*Paid/ })).toBeVisible()
})

for (const lang of ['en', 'ar'] as const) {
  test(`the fines book is usable on a phone and passes the checks in ${lang}`, async ({ page }) => {
    const { branchId } = await signUp(page)
    await api(page.request, finesApi.add, {
      branchId,
      body: {
        authority: 'Dubai Municipality',
        category: 'food_safety',
        what: 'A long description of what was found in the kitchen during the visit of the inspector',
        issuedOn: day(-10),
        amountFils: 1_500_000,
        payBy: day(-1),
      },
    })
    if (lang === 'ar') await useArabic(page)
    await page.goto('/compliance/fines')
    await expect(page.getByRole('table')).toBeVisible()
    await expectGoodPage(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await expectGoodPage(page)
    await page.getByRole('button', { name: /Dubai Municipality/ }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await expectGoodPage(page)
  })
}
