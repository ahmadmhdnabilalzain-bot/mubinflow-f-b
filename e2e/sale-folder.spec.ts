import { dealroomApi, identityApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

const pdf = { name: 'lease.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 lease') }

test('an owner seals a folder, sends a link, and sees what was opened', async ({ page, browser }) => {
  await signUp(page)
  await page.goto('/money/sale-folder')
  await expect(page.getByText('No folder yet')).toBeVisible()
  await page.getByRole('button', { name: 'New folder' }).first().click()
  await page.getByRole('dialog').getByLabel('Name of the folder').fill('For a buyer')
  await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click()
  const folder = page.getByRole('region', { name: 'For a buyer' })
  await folder.getByRole('button', { name: 'Add a document' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('What it is').fill('Lease')
  await dialog.locator('input[type=file]').setInputFiles(pdf)
  await expect(dialog.getByText('File 1')).toBeVisible()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await folder.getByRole('button', { name: 'Seal the folder' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Seal it' }).click()
  await expect(folder.getByText(/Fingerprint of the folder/)).toBeVisible()
  await expect(folder.getByRole('button', { name: 'Add a document' })).toHaveCount(0)
  await folder.getByRole('button', { name: 'Give someone a link' }).click()
  await page.getByRole('dialog').getByLabel('Who it is for').fill('Buyer A')
  await page.getByRole('dialog').getByRole('button', { name: 'Make the link' }).click()
  const url = await page.getByRole('dialog').getByLabel('Link', { exact: true }).inputValue()
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()

  const reader = await (await browser.newContext()).newPage()
  await reader.goto(new URL(url).pathname)
  await expect(reader.getByRole('heading', { level: 1, name: /For a buyer/ })).toBeVisible()
  await expect(reader.getByText(/For Buyer A\./)).toBeVisible()
  const download = reader.waitForEvent('download')
  await reader.getByRole('link', { name: 'Lease' }).click()
  await download
  await page.reload()
  await expect(folder.getByText(/· Lease/)).toBeVisible()

  await folder.getByRole('button', { name: 'Close the link of Buyer A' }).click()
  await expect(folder.getByText('Closed', { exact: true })).toBeVisible()
  await reader.reload()
  await expect(reader.getByText('This folder is not available')).toBeVisible()
})

for (const lang of ['en', 'ar'] as const) {
  test(`the sale folder and its reading page pass the checks on a phone in ${lang}`, async ({ page }) => {
    await signUp(page)
    await api(page.request, identityApi.me)
    const { id } = await api(page.request, dealroomApi.createFolder, { body: { name: 'For a buyer' } })
    await api(page.request, dealroomApi.seal, { params: { id } })
    const { url } = await api(page.request, dealroomApi.createLink, {
      params: { id },
      body: { who: 'A', days: 7 },
    })
    if (lang === 'ar') await useArabic(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/money/sale-folder')
    await expect(page.getByRole('region', { name: 'For a buyer' })).toBeVisible()
    await expectGoodPage(page)
    await page.goto(new URL(url).pathname)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByRole('table').first()).toBeVisible()
    await expectGoodPage(page)
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/folder-${lang}.png`, fullPage: true })
  })
}
