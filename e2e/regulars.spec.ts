import { execFileSync } from 'node:child_process'
import { complaintsApi, familyApi, guestsApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, type SignedUp, signUp, test, useArabic } from './support/fixtures.ts'

const PHONE = { width: 390, height: 844 }

function daysPass(what: string, { companyId, branchId }: SignedUp, guestId = ''): string {
  const db = process.env.MF_E2E_DB ?? 'mubinflow_e2e'
  const host = process.env.MF_TEST_PG_HOST ?? 'localhost:5432'
  const url = `postgres://mubinflow_app:mubinflow_app@${host}/${db}`
  const args = ['e2e/support/regulars.ts', what, companyId, branchId, url, guestId]
  return execFileSync('node', args).toString().trim()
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

test('a promise to a guest shows where they are served and is ticked off', async ({ page }) => {
  await signUp(page)
  const guest = await api(page.request, guestsApi.create, { body: { name: 'Mona', phones: ['0502223344'] } })
  await page.goto(`/guests/${guest.id}`)
  await page.getByRole('button', { name: 'Promise something' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('What was promised').fill('The next dessert is on us')
  await dialog.getByRole('button', { name: 'Write it down' }).click()
  await expect(page.getByText('Promised: The next dessert is on us')).toBeVisible()

  await page.goto('/guests/promises')
  await expect(page.getByText('The next dessert is on us')).toBeVisible()
  await expectGoodPage(page)

  await page.goto('/find-guest')
  await page.getByLabel('Regular number, phone or name').fill('0502223344')
  await expect(page.getByText('Promised: The next dessert is on us')).toBeVisible()
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Given' }).click()
  await expect(page.getByText('Promised: The next dessert is on us')).toHaveCount(0)

  await page.goto('/guests/promises')
  await expect(page.getByText('No promise is waiting')).toBeVisible()
  await page.getByRole('tab', { name: 'Done or gone' }).click()
  await expect(page.getByText(/Closed by Huda/)).toBeVisible()
})

test('the promise book reads well in Arabic on a phone', async ({ page }) => {
  await useArabic(page)
  await page.setViewportSize(PHONE)
  await signUp(page)
  const guest = await api(page.request, guestsApi.create, { body: { name: 'منى', phones: ['0502223344'] } })
  await page.goto(`/guests/${guest.id}`)
  await page.getByRole('button', { name: 'إضافة وعد' }).click()
  await page.getByRole('dialog').getByLabel('ما وعدنا به').fill('الحلوى القادمة على حسابنا')
  await page.getByRole('dialog').getByRole('button', { name: 'تسجيل الوعد' }).click()
  await page.goto('/guests/promises')
  await expect(page.getByText('الحلوى القادمة على حسابنا')).toBeVisible()
  await expectGoodPage(page)
})

test('new guests are followed to their third visit, and the owner writes what is sent', async ({ page }) => {
  const company = await signUp(page)
  await api(page.request, guestsApi.saveMarketingSettings, {
    body: { from: '07:00', to: '21:00', maxPerWeek: 2, approvalConfirmed: true },
  })
  const guest = await api(page.request, guestsApi.create, { body: { name: 'Noor', phones: ['0503334455'] } })
  await page.goto('/guests/first-visits')
  await expect(page.getByText('Nobody is in their first three weeks')).toBeVisible()
  daysPass('visit', company, guest.id)
  await expect(page.getByRole('link', { name: 'Noor' })).toBeVisible()
  await expect(page.getByText('21 days left').or(page.getByText('22 days left'))).toBeVisible()
  await expectGoodPage(page)

  await page.getByRole('button', { name: 'Messages that follow' }).click()
  const panel = page.getByRole('dialog')
  await panel.getByLabel('Send these messages by themselves').click()
  await panel.getByRole('button', { name: 'Save' }).click()
  await expect(panel.getByText('Write both messages in English and Arabic first')).toBeVisible()
  for (const [n, box] of (await panel.getByLabel('Message in English').all()).entries()) {
    await box.fill(`We hope to see you again ${n}`)
  }
  for (const box of await panel.getByLabel('Message in Arabic').all()) await box.fill('نتمنى رؤيتكم مجددًا')
  await panel.getByRole('button', { name: 'Save' }).click()
  await expect(panel).toHaveCount(0)
})

test('the first weeks read well in Arabic on a phone', async ({ page }) => {
  await useArabic(page)
  await page.setViewportSize(PHONE)
  const company = await signUp(page)
  const guest = await api(page.request, guestsApi.create, { body: { name: 'نور', phones: ['0503334455'] } })
  daysPass('visit', company, guest.id)
  await page.goto('/guests/first-visits')
  await expect(page.getByRole('link', { name: 'نور' })).toBeVisible()
  await expectGoodPage(page)
})

test('a missing regular is asked why, answers, and the reasons are counted', async ({ page, browser }) => {
  const company = await signUp(page)
  const guest = await api(page.request, guestsApi.create, { body: { name: 'Omar', phones: ['0504445566'] } })
  await api(page.request, guestsApi.setMarketing, {
    params: { id: guest.id },
    body: { channels: ['whatsapp'] },
  })
  daysPass('missing', company, guest.id)
  await page.goto('/guests/slipping')
  await page.getByRole('button', { name: 'Ask why' }).click()
  await expect(page.getByText(/Asked why on/)).toBeVisible()
  await expectGoodPage(page)

  const token = daysPass('asked', company)
  const phone = await (await browser.newContext({ viewport: PHONE, locale: 'en-AE' })).newPage()
  await phone.goto(`/ask/${token}`)
  await expect(phone.getByRole('heading', { name: 'What kept you away?' })).toBeVisible()
  await expectGoodPage(phone)
  await phone.getByRole('button', { name: 'Waiting too long' }).click()
  await expect(phone.getByRole('heading', { name: 'Thank you' })).toBeVisible()

  await page.reload()
  await expect(page.getByText('Reason: Waiting too long')).toBeVisible()
  await expect(page.getByText('1 of 1 asked in twelve months gave a reason')).toBeVisible()
})

test('a child goes on the family card only with the parent’s yes, and shows where they are served', async ({
  page,
}) => {
  await signUp(page)
  const guest = await api(page.request, guestsApi.create, { body: { name: 'Huda', phones: ['0506667788'] } })
  await page.goto(`/guests/${guest.id}`)
  await page.getByRole('button', { name: 'Add a child' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('First name or nickname').fill('Omar')
  await dialog.getByLabel('Birth month').selectOption('3')
  await dialog.getByLabel('Birth year').fill('2020')
  await dialog.getByRole('button', { name: 'Peanuts' }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByText('only if the parent agrees')).toBeVisible()
  await dialog.getByLabel('The parent agrees to this').click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText(/Omar · \d+ years old/)).toBeVisible()
  await expectGoodPage(page)

  await page.goto('/find-guest')
  await page.getByLabel('Regular number, phone or name').fill('0506667788')
  await expect(page.getByText(/Omar · \d+ years old/)).toBeVisible()
  await expect(page.getByText('Peanuts')).toBeVisible()

  await page.goto(`/guests/${guest.id}`)
  await page.getByRole('button', { name: 'Parent takes back their yes' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove the children' }).click()
  await expect(page.getByText('No children on this card.')).toBeVisible()
})

test('the family card reads well in Arabic on a phone', async ({ page }) => {
  await useArabic(page)
  await page.setViewportSize(PHONE)
  await signUp(page)
  const guest = await api(page.request, guestsApi.create, { body: { name: 'هدى', phones: ['0506667788'] } })
  await api(page.request, familyApi.save, {
    params: { id: guest.id, childId: crypto.randomUUID() },
    body: { name: 'عمر', birthYear: 2020, birthMonth: 3, allergies: ['peanuts'], consent: true },
  })
  await page.goto(`/guests/${guest.id}`)
  await expect(page.getByText('عمر', { exact: true })).toBeVisible()
  await expectGoodPage(page)
})
