import {
  BookingRules,
  identityApi,
  ledgerApi,
  orderingApi,
  paymentsApi,
  reservationsApi,
} from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const PHONE = { width: 390, height: 844 }

async function venue(page: Page) {
  const company = await signUp(page)
  await api(page.request, identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  const stocked = await stockVenue(company)
  await api(page.request, paymentsApi.saveGateway, {
    body: { provider: 'test' },
    branchId: company.branchId,
  })
  return { company, ...stocked }
}

for (const lang of ['en', 'ar'] as const) {
  test(`a bill is paid from a link on the guest's own phone and the till sees it (${lang})`, async ({
    page,
    browser,
  }) => {
    const { company, menu, tables } = await venue(page)
    const { branchId } = company
    const order = await api(page.request, orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables.T1], covers: 2 },
      branchId,
    })
    const full = await api(page.request, orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: menu.items.margherita, qty: 1_000 }], send: true },
      branchId,
    })
    const checkId = full.checks[0]?.id ?? ''
    const words =
      lang === 'en'
        ? {
            button: 'Payment link',
            amount: 'Amount to ask for',
            make: 'Make the link',
            scan: 'Let the guest scan this code',
            part: /a part of the bill/,
            pay: /^Pay AED/,
            pretend: 'Pay',
            paid: 'Paid. Thank you.',
            state: 'Paid',
          }
        : {
            button: 'رابط دفع',
            amount: 'المبلغ المطلوب',
            make: 'أنشئ الرابط',
            scan: 'دع الضيف يمسح هذا الرمز',
            part: /هذا جزء من الفاتورة/,
            pay: /^ادفع/,
            pretend: 'ادفع',
            paid: 'تم الدفع. شكرًا لك.',
            state: 'مدفوع',
          }
    if (lang === 'ar') await useArabic(page)
    await page.goto(`/pos/pay/${checkId}`)
    await page.getByRole('button', { name: words.button }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel(words.amount).fill('20')
    await dialog.getByRole('button', { name: words.make }).click()
    await expect(dialog.getByRole('img', { name: words.scan })).toBeVisible()
    await expectGoodPage(page)
    const [link] = await api(page.request, paymentsApi.payLinks, {
      query: { referenceId: checkId },
      branchId,
    })

    // A phone that has never signed in.
    const guest = await (await browser.newContext({ viewport: PHONE })).newPage()
    if (lang === 'ar') await useArabic(guest)
    await guest.goto(new URL(link?.url ?? '').pathname)
    await expect(guest.getByText(words.part)).toBeVisible()
    await expectGoodPage(guest)
    await guest.getByRole('button', { name: words.pay }).click()
    await guest.getByRole('button', { name: words.pretend, exact: true }).click()
    await expect(guest.getByText(words.paid)).toBeVisible()
    await expectGoodPage(guest)

    // The till did not have to be touched.
    await expect(dialog.getByText(words.state, { exact: true })).toBeVisible()
  })
}

test('a customer pays what their house account owes by a link', async ({ page }) => {
  const { company } = await venue(page)
  const { branchId } = company
  const accountId = crypto.randomUUID()
  await api(page.request, ledgerApi.saveHouseAccount, {
    params: { id: accountId },
    body: { name: 'Creek Offices', limitFils: null },
  })
  await api(page.request, ledgerApi.addOpeningCharge, {
    params: { id: accountId },
    body: { number: 'OLD-1', date: '2026-12-01', amountFils: 5_000 },
    branchId,
  })
  await page.goto('/money/customer-accounts')
  await page.getByRole('cell', { name: 'Creek Offices' }).click()
  await page.getByRole('button', { name: 'Payment link' }).click()
  await page.getByRole('button', { name: 'Make the link' }).click()
  await expect(page.getByRole('img', { name: 'Let the guest scan this code' })).toBeVisible()
  await expectGoodPage(page)
})

const tomorrow = () => new Date(Date.now() + 4 * 3_600_000 + 86_400_000).toISOString().slice(0, 10)

test('a booking deposit is paid by a link the host sends', async ({ page, browser }) => {
  const { company } = await venue(page)
  const { branchId } = company
  await api(page.request, reservationsApi.saveRules, {
    body: BookingRules.parse({
      online: true,
      deposits: [
        { minParty: 2, depositPerGuestFils: 5_000, noShowFeePerGuestFils: 4_000, lateCancelHours: 24 },
      ],
    }),
    branchId,
  })
  // The guest books and leaves without paying.
  const phone = await (await browser.newContext({ viewport: PHONE })).newPage()
  await phone.goto(`/book/${branchId}`)
  // The page shows a calendar: the day is a button that says its date.
  const day = new Date(`${tomorrow()}T12:00:00Z`)
  const named = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })
  await phone.getByRole('button', { name: new RegExp(`, ${named.format(day)}$`) }).click()
  await phone.getByRole('button', { name: '20:00', exact: true }).click()
  await phone.getByLabel('Name').fill('Mariam')
  await phone.getByLabel('Phone').fill('0501239999')
  await phone.getByRole('button', { name: 'Book my table' }).click()
  await expect(phone.getByRole('button', { name: /^Pay deposit/ })).toBeVisible()

  await page.goto(`/host?date=${tomorrow()}`)
  await page.locator('[data-reservation="Mariam"]').getByText('Mariam').click()
  const booking = page.getByRole('dialog').first()
  await booking.getByRole('button', { name: 'Payment link', exact: true }).click()
  const links = page.getByRole('dialog', { name: 'Payment link' })
  await expect(links.getByLabel('Amount to ask for')).toHaveValue(/^100/)
  const listed = page.waitForResponse(
    async (r) => r.url().includes('/payments/links?') && ((await r.json()) as unknown[]).length > 0,
  )
  await links.getByRole('button', { name: 'Make the link' }).click()
  await expect(links.getByRole('img', { name: 'Let the guest scan this code' })).toBeVisible()
  await expectGoodPage(page)
  const [link] = (await (await listed).json()) as { url: string }[]

  await phone.goto(new URL(link?.url ?? '').pathname)
  await expect(phone.getByText('Deposit for your booking')).toBeVisible()
  await phone.getByRole('button', { name: /^Pay AED\s100\.00$/ }).click()
  await phone.getByRole('button', { name: 'Pay', exact: true }).click()
  await expect(phone.getByText('Paid. Thank you.')).toBeVisible()
  // The host sees it without doing anything. Closed, if the paid deposit has not closed it already.
  if (await links.isVisible()) await page.keyboard.press('Escape')
  await expect(booking).toContainText(/Deposit paid\s*AED\s100\.00/)
})
