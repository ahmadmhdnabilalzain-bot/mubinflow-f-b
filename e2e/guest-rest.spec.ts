import {
  floorApi,
  guestOrderingApi,
  guestsApi,
  identityApi,
  orderingApi,
  paymentsApi,
  purchasingApi,
} from '@mubinflow/contracts'
import type { Browser, Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const PHONE = { width: 390, height: 844 }

/** Set MF_LOOK to a folder to keep pictures of these journeys and look at them. */
const look = async (page: Page, name: string) => {
  if (process.env.MF_LOOK) await page.screenshot({ path: `${process.env.MF_LOOK}/${name}.png` })
}

/** Any picture will do: one of the sign-in page, uploaded as the owner would. */
async function picture(page: Page) {
  await page.goto('/')
  const response = await page.request.post('/api/files?public=true', {
    multipart: { file: { name: 'picture.png', mimeType: 'image/png', buffer: await page.screenshot() } },
  })
  expect(response.ok()).toBe(true)
  return ((await response.json()) as { id: string }).id
}

const loaded = (image: ReturnType<Page['locator']>) =>
  expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)

async function venue(page: Page) {
  const company = await signUp(page, { alcoholLicensed: true })
  const { menu, tables } = await stockVenue(company)
  await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' } })
  // The company's one email account, here the practice one that delivers nothing.
  await api(page.request, purchasingApi.saveSending, {
    body: { provider: 'test', fromAddress: 'receipts@palm.example' },
  })
  // A pale colour: the pages have to darken it to stay readable, which the accessibility check would catch.
  const me = await api(page.request, identityApi.me)
  await api(page.request, identityApi.saveBrand, {
    params: { id: me.brands[0]?.id ?? '' },
    body: { name: 'Palm Kitchen', color: '#ffd400' },
  })
  const cards = await api(page.request, floorApi.qrCards, { branchId: company.branchId })
  const address = (table: string) => new URL(cards.find((c) => c.tableId === table)?.url ?? '').pathname
  return { company, menu, tables, address }
}

async function phone(browser: Browser, errors: string[], arabic = false, viewport = PHONE) {
  const page = await (
    await browser.newContext({ viewport, locale: arabic ? 'ar-AE' : 'en-AE', timezoneId: 'Asia/Dubai' })
  ).newPage()
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text())
  })
  page.on('pageerror', (e) => errors.push(String(e)))
  return page
}

const dish = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name}`) })
const dialog = (page: Page) => page.getByRole('dialog')
/** The practice gateway's own page. */
const payThere = (page: Page) => page.locator('button[value="pay"]').click()

test('an online order paid first, then the receipt, the rating and the manager', async ({
  page,
  browser,
}) => {
  const errors: string[] = []
  const { company } = await venue(page)
  // Registered for VAT, so the cart has something to say about it.
  await api(page.request, identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  const me = await api(page.request, identityApi.me)
  await api(page.request, identityApi.saveBrand, {
    params: { id: me.brands[0]?.id ?? '' },
    body: { name: 'Palm Kitchen', color: '#ffd400', logoFileId: await picture(page) },
  })
  await api(page.request, guestOrderingApi.saveShop, {
    body: { coverFileId: await picture(page) },
    branchId: company.branchId,
  })
  await page.goto('/settings/guest-ordering')
  await page.getByRole('switch', { name: 'Take orders online' }).click()
  await page.getByRole('switch', { name: 'Pick-up: paid before the kitchen starts' }).click()
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Save', exact: true }).last().click()
  await expect(page.getByRole('img', { name: 'QR code of your online shop' })).toBeVisible()

  const guest = await phone(browser, errors)
  await guest.goto(`/order/${company.branchId}`)
  // The picture across the top and the logo reach a phone that is not signed in.
  await loaded(guest.locator('main img').first())
  await loaded(guest.locator('main header img'))
  await look(guest, 'en-phone-shop')
  await expectGoodPage(guest)
  await dish(guest, 'Latte').click()
  await dialog(guest).getByRole('button', { name: /^Add/ }).click()
  await guest.getByRole('button', { name: /^See your order/ }).click()
  // Menu prices already hold the VAT, and the cart says so.
  await expect(dialog(guest).getByText('Prices include 5% VAT')).toBeVisible()
  await dialog(guest).getByLabel('Your name').fill('Noor')
  await dialog(guest).getByLabel('Mobile number').fill('050 333 3333')
  await dialog(guest)
    .getByRole('button', { name: /^Continue to payment/ })
    .click()
  // The pay sheet opens by itself, and nothing has reached the kitchen.
  await expect(dialog(guest).getByRole('button', { name: /^Pay AED/ })).toBeVisible()
  await look(guest, 'en-phone-pay-sheet')
  await expectGoodPage(guest)
  await dialog(guest).getByRole('button', { name: 'Close' }).click()
  await expect(guest.getByText(/is not sent yet/)).toBeVisible()
  await expect(guest.getByText('Waiting for payment')).toBeVisible()
  await look(guest, 'en-phone-pay-first')
  await page.goto('/pos/kitchen')
  await expect(page.getByText('Latte')).toHaveCount(0)
  await page.goto('/pos')
  await expect(page.getByText('Waiting for payment')).toBeVisible()

  await guest.getByRole('button', { name: 'Pay on your phone' }).click()
  await dialog(guest)
    .getByRole('button', { name: /^Pay AED/ })
    .click()
  await payThere(guest)
  await expect(guest.getByText(/Paid AED/)).toBeVisible()
  await page.goto('/pos/kitchen')
  await expect(page.getByText('Latte')).toBeVisible()

  // The kitchen hands it out: how it was is asked once the guest has it.
  const { tickets } = await api(page.request, orderingApi.kitchen, { query: {}, branchId: company.branchId })
  for (const from of ['new', 'preparing', 'ready'] as const) {
    await api(page.request, orderingApi.bumpTicket, {
      params: { id: tickets[0]?.id ?? '' },
      body: { from },
      branchId: company.branchId,
    })
  }
  const [receipt] = await Promise.all([
    guest.waitForEvent('popup'),
    guest.getByRole('link', { name: 'Open the receipt' }).click(),
  ])
  await receipt.setViewportSize(PHONE)
  await expect(receipt.getByText('Latte')).toBeVisible()
  // What the consumer law asks of a receipt, in Arabic and in English.
  const facts = receipt.getByTestId('receipt-facts')
  await expect(facts).toContainText('TRN / رقم التسجيل الضريبي')
  await expect(facts).toContainText('100000000000003')
  await expect(facts).toContainText('Date of supply / تاريخ التوريد')
  await expect(receipt.getByRole('heading', { level: 1 })).toContainText('Palm Kitchen LLC')
  await expect(receipt.getByText('Tax Invoice / فاتورة ضريبية')).toBeVisible()
  await expect(receipt.getByText('Total before VAT / الإجمالي قبل الضريبة')).toBeVisible()
  await expect(receipt.getByText('VAT 5% / ضريبة القيمة المضافة 5٪')).toBeVisible()
  await expectGoodPage(receipt)
  await receipt.getByRole('button', { name: '2 stars' }).click()
  await receipt.getByLabel('A word for us? (optional)').fill('The coffee was cold')
  await look(receipt, 'en-phone-receipt')
  await expectGoodPage(receipt)
  await receipt.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(receipt.getByText('Thank you.', { exact: false })).toBeVisible()
  await receipt.getByLabel('Your mobile number').fill('050 333 3333')
  await receipt.getByRole('button', { name: 'Send it to my phone' }).click()
  await expect(receipt.getByText('Sent. It arrives in a moment.')).toBeVisible()
  await receipt.getByLabel('Your email').fill('noor@example.com')
  await receipt.getByRole('button', { name: 'Email the receipt' }).click()
  await expect(receipt.getByText('We will email it in a few minutes.')).toBeVisible()
  await expectGoodPage(receipt)
  await receipt.setViewportSize({ width: 1366, height: 768 })
  await look(receipt, 'en-desktop-receipt')

  await page.goto('/guests/feedback')
  await expect(page.getByText('The coffee was cold')).toBeVisible()
  const notices = await api(page.request, identityApi.listNotifications, { query: {} })
  expect(notices.items.map((n) => n.kind)).toContain('guests.bad_feedback')
  expect(errors).toEqual([])
})

test('a busy kitchen slows the shop down, in Arabic too', async ({ page, browser }) => {
  const errors: string[] = []
  const { company } = await venue(page)
  await api(page.request, guestOrderingApi.saveShop, { body: { enabled: true }, branchId: company.branchId })
  await page.goto('/pos')
  await page.getByRole('button', { name: 'Kitchen busy: slow online orders' }).click()
  await expect(page.getByText('Online orders are slowed down')).toBeVisible()
  await expectGoodPage(page)

  const guest = await phone(browser, errors, true)
  await guest.goto(`/order/${company.branchId}`)
  await expect(guest.getByText(/مطبخنا مزدحم/)).toBeVisible()
  await look(guest, 'ar-phone-shop-busy')
  await expectGoodPage(guest)

  await useArabic(page)
  await page.goto('/settings/guest-ordering')
  await expect(page.getByRole('heading', { name: 'طلب الضيوف' })).toBeVisible()
  await look(page, 'ar-desktop-settings')
  await expectGoodPage(page)
  expect(errors).toEqual([])
})

test('pay only: the waiter takes the order, the guest pays it, in Arabic', async ({ page, browser }) => {
  const errors: string[] = []
  const { company, menu, tables, address } = await venue(page)
  await api(page.request, guestOrderingApi.saveSettings, {
    body: { defaultMode: 'pay_only' },
    branchId: company.branchId,
  })
  const order = await api(page.request, orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T1] },
    branchId: company.branchId,
  })
  await api(page.request, orderingApi.addLines, {
    params: { id: order.id },
    body: { lines: [{ menuItemId: menu.items.steak, qty: 300_000 }], send: true },
    branchId: company.branchId,
  })

  const guest = await phone(browser, errors, true)
  await guest.goto(address(tables.T1))
  await expect(guest.getByText('اطلب من فريقنا.', { exact: false })).toBeVisible()
  await expect(guest.getByText('ستيك', { exact: false })).toBeVisible()
  await expectGoodPage(guest)

  // The call banner, as the floor sees it, on a desktop and on a phone.
  await guest.getByRole('button', { name: 'اطلب النادل' }).click()
  await useArabic(page)
  await page.goto('/pos')
  await expect(page.getByText('T1', { exact: false }).first()).toBeVisible()
  await look(page, 'ar-desktop-calls')
  await expectGoodPage(page)
  await page.setViewportSize(PHONE)
  await look(page, 'ar-phone-calls')
  await expectGoodPage(page)

  await guest.getByRole('button', { name: 'ادفع من هاتفك' }).click()
  await look(guest, 'ar-phone-pay-sheet')
  await expectGoodPage(guest)
  await dialog(guest).getByRole('button', { name: /^ادفع/ }).click()
  await payThere(guest)
  // The receipt of the payment, with its amount: not the line that says the visit is over.
  await expect(guest.getByText(/تم دفع .*د\.إ/)).toBeVisible()
  await guest.getByRole('button', { name: '5 نجوم' }).click()
  await guest.getByRole('button', { name: 'إرسال' }).click()
  await expect(guest.getByText('شكراً لكم.', { exact: false })).toBeVisible()
  await look(guest, 'ar-phone-after-paying')
  await expectGoodPage(guest)

  const [receipt] = await Promise.all([
    guest.waitForEvent('popup'),
    guest.getByRole('link', { name: 'افتح الإيصال' }).click(),
  ])
  await receipt.setViewportSize(PHONE)
  await expect(receipt.getByText('ستيك', { exact: false })).toBeVisible()
  await receipt.getByLabel('بريدك الإلكتروني').fill('layla@example.com')
  await receipt.getByRole('button', { name: 'أرسل الإيصال بالبريد' }).click()
  await expect(receipt.getByText('سنرسله إلى بريدك خلال دقائق.')).toBeVisible()
  await look(receipt, 'ar-phone-receipt')
  await expectGoodPage(receipt)
  const feedback = await api(page.request, guestsApi.feedback, { query: { show: 'all' } })
  expect(feedback.items).toMatchObject([{ rating: 5 }])
  expect(errors).toEqual([])
})

test('a recognised guest takes their usual with one tap', async ({ page, browser }) => {
  const errors: string[] = []
  const { tables, address } = await venue(page)
  const guest = await phone(browser, errors)
  const recognise = async () => {
    await guest.goto(address(tables.T1))
    await expect(guest.getByRole('heading', { name: 'Palm Kitchen' })).toBeVisible()
    const sent = await api(guest.request, guestOrderingApi.phoneCode, {
      body: { phone: '050 512 3456', language: 'en' },
    })
    await api(guest.request, guestOrderingApi.phoneVerify, {
      body: { code: sent.testCode ?? '', name: 'Layla', language: 'en' },
    })
  }
  await recognise()
  await guest.reload()
  await dish(guest, 'Latte').click()
  await dialog(guest).getByRole('button', { name: /^Add/ }).click()
  await guest.getByRole('button', { name: /^See your order/ }).click()
  await dialog(guest)
    .getByRole('button', { name: /^Send to the kitchen/ })
    .click()
  await api(page.request, guestOrderingApi.saveSettings, {
    body: { defaultMode: 'pay' },
    branchId: (await api(page.request, identityApi.me)).branches[0]?.id ?? '',
  })
  await guest.reload()
  await guest.getByRole('button', { name: 'Your table' }).click()
  await guest.getByRole('button', { name: 'Pay on your phone' }).click()
  await dialog(guest)
    .getByRole('button', { name: /^Pay AED/ })
    .click()
  await payThere(guest)
  await expect(guest.getByText(/Paid AED/)).toBeVisible()

  // Another evening: a fresh scan, the same number.
  await guest.context().clearCookies()
  await guest.evaluate(() => localStorage.clear())
  await recognise()
  await guest.reload()
  await expect(guest.getByRole('heading', { name: 'Last time you had' })).toBeVisible()
  await look(guest, 'en-phone-usual')
  await expectGoodPage(guest)
  await guest.getByRole('button', { name: 'Add this to my order' }).click()
  await dialog(guest)
    .getByRole('button', { name: /^Send to the kitchen/ })
    .click()
  await expect(guest.getByText(/is with the kitchen/)).toBeVisible()
  expect(errors).toEqual([])
})

test('a kiosk paid at the counter, in Arabic', async ({ page, browser }) => {
  const errors: string[] = []
  const { company } = await venue(page)
  await api(page.request, guestOrderingApi.saveSettings, {
    body: { kioskPayFirst: true },
    branchId: company.branchId,
  })
  const { pairingCode } = await api(page.request, identityApi.createDevice, {
    body: { name: 'Counter tablet', kind: 'waiter' },
    branchId: company.branchId,
  })
  const tablet = await phone(browser, errors, true, { width: 800, height: 1280 })
  await tablet.goto('/device')
  await tablet.locator('input').fill(pairingCode)
  await tablet.locator('button[type="submit"]').click()
  await expect(tablet.locator('input')).toHaveCount(0)
  await tablet.goto('/kiosk')
  await expect(tablet.getByRole('heading', { name: 'Palm Kitchen' })).toBeVisible()
  await look(tablet, 'ar-kiosk-menu')
  await expectGoodPage(tablet)
  await tablet.getByRole('button', { name: /^لاتيه/ }).click()
  await look(tablet, 'ar-kiosk-dish')
  await expectGoodPage(tablet)
  await dialog(tablet).getByRole('button', { name: /^أضف/ }).click()
  await tablet.getByRole('button', { name: /^شاهد طلبك|طلبك/ }).click()
  // Said before anything is ordered.
  await expect(dialog(tablet).getByText('الدفع عند الكاونتر. نبدأ التحضير بعد الدفع.')).toBeVisible()
  await look(tablet, 'ar-kiosk-cart')
  await expectGoodPage(tablet)
  await dialog(tablet)
    .getByRole('button', { name: /^اطلب ·/ })
    .click()
  await expect(tablet.getByText('يرجى الدفع عند الكاونتر. نبدأ', { exact: false })).toBeVisible()
  await look(tablet, 'ar-kiosk-thanks')
  await expectGoodPage(tablet)
  await page.goto('/pos/kitchen')
  await expect(page.getByText('Latte')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('table cards carry the logo of the brand that sells here (E5, C8)', async ({ page }) => {
  await venue(page)
  const me = await api(page.request, identityApi.me)
  await api(page.request, identityApi.saveBrand, {
    params: { id: me.brands[0]?.id ?? '' },
    body: { name: 'Palm Kitchen', logoFileId: await picture(page) },
  })
  await page.goto('/print/table-cards')
  const card = page.locator('article[data-card="T1"]')
  await expect(card).toContainText('Palm Kitchen')
  await loaded(card.locator('img'))
  await look(page, 'en-desktop-table-cards')
})
