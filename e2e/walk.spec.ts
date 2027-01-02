import { wallApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

test('the walk round asks for a photo and keeps what is wrong on top', async ({ page }) => {
  await signUp(page)
  await page.goto('/compliance/walk')
  const row = (name: string) =>
    page.getByRole('listitem').filter({ has: page.getByRole('heading', { name }) })
  await expect(row('Trade licence').getByText('Not looked at')).toBeVisible()

  await row('Prices clearly shown')
    .getByRole('button', { name: /Look and photograph/ })
    .click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: 'It is there and right' })).toBeDisabled()
  await dialog.getByRole('button', { name: 'It is missing' }).click()
  await expect(row('Prices clearly shown').getByText('Not right')).toBeVisible()

  await row('Prices clearly shown')
    .getByRole('button', { name: /Look and photograph/ })
    .click()
  await page.getByRole('dialog').locator('input[type=file]').setInputFiles('e2e/support/practice-picture.jpg')
  await expect(page.getByRole('dialog').getByText('File 1')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'It is there and right' }).click()
  await expect(row('Prices clearly shown').getByText('In order')).toBeVisible()
  await expect(row('Prices clearly shown').getByRole('link', { name: 'Last photo' })).toBeVisible()

  await page.getByRole('button', { name: 'Add your own' }).click()
  await page.getByRole('dialog').getByLabel('What must be there').fill('First aid box notice')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(row('First aid box notice')).toBeVisible()
  await row('First aid box notice').getByRole('button', { name: 'Not needed here' }).click()
  await page.getByRole('dialog').getByLabel('Why not?').fill('The box has no notice')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(row('First aid box notice').getByText('Not needed', { exact: true })).toBeVisible()
})

for (const lang of ['en', 'ar'] as const) {
  test(`the walk round fits a phone and passes the checks in ${lang}`, async ({ page }) => {
    const { branchId } = await signUp(page, { shishaLicensed: true })
    await api(page.request, wallApi.check, {
      branchId,
      body: { key: 'wall_prices', seen: 'damaged', note: 'Torn' },
    })
    if (lang === 'ar') await useArabic(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/compliance/walk')
    await expect(page.getByRole('listitem').first()).toBeVisible()
    await expectGoodPage(page)
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/walk-${lang}.png` })
  })
}
