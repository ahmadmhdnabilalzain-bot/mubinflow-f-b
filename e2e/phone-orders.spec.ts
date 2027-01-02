import { guestOrderingApi, inboxApi, orderingApi, paymentsApi, phoneOrderApi } from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const PHONE = { width: 390, height: 844 }
const look = async (page: Page, name: string) => {
  if (process.env.MF_LOOK) await page.screenshot({ path: `${process.env.MF_LOOK}/${name}.png` })
}

test('a caller orders a delivery, gets a link and pays before it is cooked', async ({ page, browser }) => {
  const errors: string[] = []
  const company = await signUp(page)
  const { menu } = await stockVenue(company)
  await api(page.request, inboxApi.saveAccount, {
    params: { branchId: company.branchId },
    body: { channel: 'sms', provider: 'test', senderId: 'PALM' },
  })
  await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' } })
  await api(page.request, guestOrderingApi.saveShop, {
    body: { zones: [{ name: 'Marina', nameAr: 'المارينا', feeFils: 1_000, minOrderFils: 0 }] },
    branchId: company.branchId,
  })
  const order = await api(page.request, orderingApi.openOrder, {
    body: { channel: 'phone' },
    branchId: company.branchId,
  })
  await api(page.request, orderingApi.addLines, {
    params: { id: order.id },
    body: {
      lines: [
        { menuItemId: menu.items.latte, qty: 1_000, options: [{ optionId: menu.options['Full fat'] ?? '' }] },
      ],
    },
    branchId: company.branchId,
  })

  await page.goto(`/pos/order/${order.id}`)
  await page.getByRole('button', { name: 'Where and when' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Phone', { exact: false }).first().fill('050 333 3333')
  await dialog.getByLabel('Name', { exact: false }).first().fill('Noor')
  await dialog.getByLabel('How does it get to them?').selectOption('delivery')
  await dialog.getByLabel('Address', { exact: false }).last().fill('Tower 3, flat 1204')
  await expectGoodPage(page)
  await dialog.getByRole('button', { name: 'Save details' }).click()
  await expect(page.getByRole('region', { name: 'Pick-up or delivery' })).toContainText('Delivery to Marina')
  await expect(page.getByText('Promise about 30 minutes')).toBeVisible()
  await page.getByRole('button', { name: 'Send a pay link' }).click()
  await look(page, 'en-desktop-phone-order')
  await page.getByRole('dialog').getByRole('switch', { name: 'Cook only once it is paid' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Send the link' }).click()
  await expect(page.getByText('The link is on its way.').first()).toBeVisible()

  // The caller opens the link on their own phone, in Arabic.
  const { items } = await api(page.request, inboxApi.threads, {
    query: { show: 'all' },
    branchId: company.branchId,
  })
  const thread = await api(page.request, inboxApi.thread, {
    params: { id: items[0]?.id ?? '' },
    branchId: company.branchId,
  })
  const link = /https?:\/\/\S+\/bill\/\S+/.exec(thread.messages.map((m) => m.body).join(' '))?.[0] ?? ''
  const guest = await (await browser.newContext({ viewport: PHONE, locale: 'ar-AE' })).newPage()
  guest.on('pageerror', (e) => errors.push(String(e)))
  await guest.goto(new URL(link).pathname)
  await expect(guest.getByText('نبدأ التحضير بعد الدفع.', { exact: false })).toBeVisible()
  await look(guest, 'ar-phone-bill')
  await expectGoodPage(guest)
  await guest.getByRole('button', { name: /^ادفع/ }).click()
  await guest.locator('button[value="pay"]').click()
  await expect(guest.getByText('تم دفع هذا الطلب.', { exact: false })).toBeVisible()
  await look(guest, 'ar-phone-bill-paid')
  await expectGoodPage(guest)
  await page.goto('/pos/kitchen')
  await expect(page.getByText('Latte')).toBeVisible()

  // The next call from the same number, on a staff phone in Arabic.
  const next = await api(page.request, orderingApi.openOrder, {
    body: { channel: 'phone' },
    branchId: company.branchId,
  })
  await api(page.request, phoneOrderApi.save, {
    params: { id: next.id },
    body: {
      name: 'Noor',
      phone: '050 333 3333',
      kind: 'delivery',
      zone: 'Marina',
      address: 'Tower 3, flat 1204',
    },
    branchId: company.branchId,
  })
  await useArabic(page)
  await page.goto(`/pos/order/${next.id}`)
  await page.setViewportSize(PHONE)
  await expect(page.getByRole('region', { name: 'الاستلام أو التوصيل' })).toBeVisible()
  await look(page, 'ar-phone-phone-order')
  await expectGoodPage(page)
  expect(errors).toEqual([])
})
