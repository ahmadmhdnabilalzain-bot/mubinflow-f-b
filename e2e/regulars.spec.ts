import { execFileSync } from 'node:child_process'
import { complaintsApi, guestsApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, type SignedUp, signUp, test, useArabic } from './support/fixtures.ts'

const PHONE = { width: 390, height: 844 }

function daysPass(what: string, { companyId, branchId }: SignedUp): string {
  const db = process.env.MF_E2E_DB ?? 'mubinflow_e2e'
  const host = process.env.MF_TEST_PG_HOST ?? 'localhost:5432'
  const url = `postgres://mubinflow_app:mubinflow_app@${host}/${db}`
  return execFileSync('node', ['e2e/support/regulars.ts', what, companyId, branchId, url]).toString().trim()
}

test('a complaint gets a person and a deadline, is dealt with, and the guest says it was not put right', async ({
  page,
  browser,
}) => {
  const company = await signUp(page)
  const guest = await api(page.request, guestsApi.create, { body: { name: 'Saif', phones: ['0501112233'] } })
  await api(page.request, guestsApi.addFeedback, {
    branchId: company.branchId,
    body: { guestId: guest.id, rating: 1, comment: 'The food was cold' },
  })

  await page.goto('/guests/feedback')
  await expect(page.getByText('Nobody is in charge yet')).toBeVisible()
  await page.getByRole('button', { name: 'Who is in charge' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Person in charge').selectOption({ label: 'Huda' })
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Huda is in charge')).toBeVisible()

  await page.getByRole('button', { name: 'Answer' }).click()
  await dialog.getByLabel('What did you do?').fill('Called and apologised')
  await dialog.getByLabel('What else it cost (optional)').fill('35')
  await dialog.getByLabel(/agrees to one message/).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Nothing to answer')).toBeVisible()

  const token = daysPass('complaint', company)
  const context = await browser.newContext({ viewport: PHONE, locale: 'en-AE' })
  const phone = await context.newPage()
  await phone.goto(`/ask/${token}`)
  await expect(phone.getByRole('heading', { name: 'Did we put it right?' })).toBeVisible()
  await expectGoodPage(phone)
  await phone.getByLabel('Anything to add? (optional)').fill('Still waiting')
  await phone.getByRole('button', { name: 'No, not yet' }).click()
  await expect(phone.getByRole('heading', { name: 'Thank you' })).toBeVisible()

  await page.reload()
  await expect(page.getByText('The guest says it was not put right.')).toBeVisible()
  await expect(page.getByText('Still waiting')).toBeVisible()
  await expect(page.getByText('It cost AED\u00a035.00')).toBeVisible()
  await expectGoodPage(page)

  await page.getByRole('button', { name: 'Complaint deadlines' }).click()
  await dialog.getByLabel('Hours to deal with a complaint').fill('12')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  expect(await api(page.request, complaintsApi.settings)).toMatchObject({ answerHours: 12 })
})

test('the complaint pages read well in Arabic on a phone', async ({ page }) => {
  await useArabic(page)
  await page.setViewportSize(PHONE)
  const company = await signUp(page)
  await api(page.request, guestsApi.addFeedback, { branchId: company.branchId, body: { rating: 2 } })
  await page.goto('/guests/feedback')
  await expect(page.getByText('لم يُعيَّن مسؤول بعد')).toBeVisible()
  await expectGoodPage(page)
})
