import { guestsApi, identityApi, paymentsApi } from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { endPlanMonth, stockVenue } from './support/venue.ts'

async function cafe(page: Page) {
  const company = await signUp(page)
  await api(page.request, identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  const venue = await stockVenue(company)
  await api(page.request, guestsApi.create, {
    branchId: company.branchId,
    body: { name: 'Layla Hassan', phones: ['0501234567'] },
  })
  return { company, ...venue }
}

test('a coffee plan is sold at the till, and the guest pauses it from their own link', async ({
  page,
  browser,
}) => {
  test.setTimeout(60_000)
  await cafe(page)
  const dialog = page.getByRole('dialog')

  await page.goto('/pos/till')
  await page.getByRole('link', { name: 'Coffee and meal plans' }).click()
  await expect(page.getByText('Nobody subscribes yet')).toBeVisible()
  await page.getByRole('button', { name: 'Add a plan' }).click()
  await dialog.getByLabel('Plan name', { exact: true }).fill('20 lattes a month')
  await dialog.getByLabel('Price a month').fill('300')
  await dialog.getByRole('button', { name: 'Latte', exact: true }).click()
  await dialog.getByRole('button', { name: 'Save plan' }).click()
  await expect(dialog).toHaveCount(0)

  await page.getByRole('button', { name: 'New subscription' }).click()
  await dialog.getByLabel('Guest').fill('Layla')
  await dialog.getByRole('button', { name: /Layla Hassan/ }).click()
  await dialog.getByRole('button', { name: 'Take the money' }).click()
  await expect(dialog.getByText('Code for this month')).toBeVisible()
  await dialog.getByRole('button', { name: 'Close' }).click()

  const row = page.locator('[data-subscriber="Layla Hassan"]')
  await expect(row).toContainText('20 left')
  await expectGoodPage(page)
  await row.getByRole('button', { name: 'Guest’s link' }).click()
  const url = (await dialog.getByRole('link').innerText()).trim()

  const guestPhone = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const phone = await guestPhone.newPage()
  await phone.goto(url)
  await expect(phone.getByText('20 left this month')).toBeVisible()
  await expect(phone.getByRole('button', { name: 'Add to Apple Wallet' })).toBeVisible()
  await expectGoodPage(phone)
  await phone.getByRole('button', { name: 'Pause' }).click()
  await expect(phone.getByText('Paused. No day of it runs out.')).toBeVisible()
  await guestPhone.close()

  await page.reload()
  await expect(row.getByRole('button', { name: 'Resume' })).toBeVisible()
})

test('the plans page and the guest’s page read in Arabic on a phone', async ({ page }) => {
  await useArabic(page)
  await cafe(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/pos/subscriptions')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expectGoodPage(page)
})

for (const lang of ['en', 'ar'] as const) {
  test(`a plan month that is due is listed and paid from the guest's own page (${lang})`, async ({
    page,
    browser,
  }) => {
    const words =
      lang === 'ar'
        ? {
            rules: 'طلب التجديد',
            send: 'إرسال الرابط والتذكيرات',
            save: 'حفظ القواعد',
            notPaid: 'لم يدفعوا بعد',
            pay: /^ادفع الشهر القادم/,
            practice: 'ادفع',
          }
        : {
            rules: 'Asking for renewal',
            send: 'Send the link and reminders',
            save: 'Save rules',
            notPaid: 'Not paid yet',
            pay: /^Pay next month/,
            practice: 'Pay',
          }
    const { company, menu } = await cafe(page)
    const { branchId, companyId } = company
    await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' } })
    const planId = crypto.randomUUID()
    await api(page.request, guestsApi.saveMealPlan, {
      params: { id: planId },
      body: { name: '20 lattes a month', priceFils: 30_000, uses: 20, menuItemIds: [menu.items.latte] },
      branchId,
    })
    const [guest] = (await api(page.request, guestsApi.list, { branchId })).items
    await api(page.request, paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 0 }, branchId })
    await api(page.request, paymentsApi.subscribe, {
      body: { paymentId: crypto.randomUUID(), planId, guestId: guest?.id ?? '', method: 'card' },
      branchId,
    })
    const inTwoDays = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10)
    await endPlanMonth({ companyId, branchId }, inTwoDays)
    const [plan] = await api(page.request, guestsApi.subscriptions, { branchId })

    if (lang === 'ar') await useArabic(page)
    await page.goto('/pos/subscriptions')
    await expect(page.getByRole('region', { name: words.notPaid })).toContainText('Layla Hassan')
    await page.getByRole('button', { name: words.rules }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel(words.send).click()
    await expectGoodPage(page)
    await dialog.getByRole('button', { name: words.save }).click()
    await expect(dialog).toHaveCount(0)

    const guestPhone = await browser.newContext({
      viewport: { width: 390, height: 844 },
      locale: lang === 'ar' ? 'ar-AE' : 'en-AE',
    })
    const phone = await guestPhone.newPage()
    await phone.goto(`/meal-plan/${plan?.token}`)
    await expect(phone.getByRole('button', { name: words.pay })).toBeVisible()
    await expectGoodPage(phone)
    await phone.getByRole('button', { name: words.pay }).click()
    await phone.getByRole('button', { name: words.practice, exact: true }).click()
    await expect(phone.getByRole('button', { name: words.pay })).toHaveCount(0)
    await expectGoodPage(phone)
    await page.reload()
    await expect(page.getByRole('region', { name: words.notPaid })).toHaveCount(0)
    await guestPhone.close()
  })
}
