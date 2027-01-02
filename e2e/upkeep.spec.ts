import { appendFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { expect, expectGoodPage, openFromMenu, signUp, test, useArabic } from './support/fixtures.ts'

/** What the backup tool of a server would write. */
function backupWentThrough(baseURL: string) {
  const directory = `.data/e2e-status-${new URL(baseURL).port}`
  mkdirSync(directory, { recursive: true })
  const at = new Date().toISOString()
  for (const kind of ['backup', 'restore_test']) {
    appendFileSync(
      path.join(directory, 'status.jsonl'),
      `${JSON.stringify({ id: crypto.randomUUID(), kind, ok: true, at })}\n`,
    )
  }
}

test('the owner sees that the backups are made and what is left to set up', async ({ page, baseURL }) => {
  backupWentThrough(baseURL ?? '')
  await signUp(page)
  await page.goto('/')
  await openFromMenu(page, 'Settings', 'Health')
  await expect(page.getByTestId('check-backup')).toContainText('Last backup')
  await expect(page.getByTestId('check-restore_test')).toContainText('could be read')
  await expect(page.getByTestId('check-copy')).toContainText('Backups lie on this computer only.')
  await expect(page.getByTestId('check-copy')).toContainText('Plug in a USB drive')
  await expect(page.getByTestId('check-certificate')).toContainText('cannot use the camera')
  await expect(page.getByTestId('check-database')).toContainText('The database answers')
  await page.getByRole('button', { name: 'Check again' }).click()
  await expect(page.getByTestId('check-backup')).toContainText('Last backup')
})

test('the owner prints what to do when the computer breaks, before it does', async ({ page }) => {
  await signUp(page)
  await page.goto('/settings/health')
  await page.getByRole('link', { name: 'If this computer breaks' }).click()
  await expect(page.getByRole('heading', { name: 'If the computer breaks' })).toBeVisible()
  await expect(page.getByText('Recovery key:')).toBeVisible()
  await expect(page.getByText('Palm Kitchen')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Print' })).toBeVisible()
})

for (const lang of ['en', 'ar'] as const) {
  test(`the health page is accessible and fits a phone (${lang})`, async ({ page, baseURL }) => {
    backupWentThrough(baseURL ?? '')
    if (lang === 'ar') await useArabic(page)
    await signUp(page)
    for (const size of [
      { width: 1366, height: 768 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size)
      await page.goto('/settings/health')
      await expect(page.getByTestId('check-backup')).toBeVisible()
      await expectGoodPage(page)
      await page.goto('/print/computer-broke')
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await expectGoodPage(page)
    }
  })
}
