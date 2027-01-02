import {
  complianceApi,
  floorApi,
  guestOrderingApi,
  identityApi,
  type Order,
  orderingApi,
  paymentsApi,
  taxApi,
} from '@mubinflow/contracts'
import { billRows, type Fils } from '@mubinflow/core'
import type { Browser, Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const PHONE = { width: 390, height: 844 }

async function venue(page: Page) {
  const company = await signUp(page, { alcoholLicensed: true })
  const { tables } = await stockVenue(company)
  await api(page.request, complianceApi.saveServing, {
    body: { alcoholSelfOrder: 'allow' },
    branchId: company.branchId,
  })
  const cards = await api(page.request, floorApi.qrCards, { branchId: company.branchId })
  const address = (table: string) => {
    const url = cards.find((c) => c.tableId === table)?.url ?? ''
    return new URL(url).pathname
  }
  return { company, tables, address }
}

/** Somebody else's phone: its own cookies and storage, and its console errors fail the test too. */
async function phone(browser: Browser, errors: string[], arabic = false) {
  const page = await (
    await browser.newContext({ viewport: PHONE, locale: arabic ? 'ar-AE' : 'en-AE' })
  ).newPage()
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text())
  })
  page.on('pageerror', (e) => errors.push(String(e)))
  return page
}

const dish = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name}`) })
const dialog = (page: Page) => page.getByRole('dialog')

test('two phones and a waiter at one table', async ({ page, browser }) => {
  const errors: string[] = []
  const { company, tables, address } = await venue(page)
  const layla = await phone(browser, errors)
  await layla.goto(address(tables.T1))
  await expect(layla.getByRole('heading', { name: 'Palm Kitchen' })).toBeVisible()
  await expect(layla.getByText('Marina · Table T1')).toBeVisible()
  await expectGoodPage(layla)
  // An old, small phone: nothing may stick out of the side.
  await layla.setViewportSize({ width: 320, height: 568 })
  await expectGoodPage(layla)
  await layla.setViewportSize(PHONE)

  // A pizza without onion and with a note, and a coffee: sent without anybody's help.
  await dish(layla, 'Margherita').click()
  await expect(dialog(layla)).toContainText('Contains: Gluten, Milk')
  await dialog(layla).getByRole('button', { name: 'No onion' }).click()
  await dialog(layla).getByLabel('A note about this dish').fill('Well done please')
  await expectGoodPage(layla)
  await dialog(layla).getByRole('button', { name: /^Add/ }).click()
  await dish(layla, 'Latte').click()
  await dialog(layla).getByRole('button', { name: /^Add/ }).click()
  await layla.getByRole('button', { name: /^See your order: 2 items/ }).click()
  await dialog(layla).getByLabel('Your name (if you like)').fill('Layla')
  await expectGoodPage(layla)
  await dialog(layla)
    .getByRole('button', { name: /^Send to the kitchen/ })
    .click()
  await expect(layla.getByText(/Order \d+ is with the kitchen/)).toBeVisible()
  await expect(layla.getByText('Received').first()).toBeVisible()

  const { orders } = await api(page.request, orderingApi.board, { branchId: company.branchId })
  expect(orders).toHaveLength(1)
  const id = orders[0]?.id ?? ''

  // The waiter adds to the same bill.
  await page.goto(`/pos/order/${id}`)
  await expect(page.getByText('Well done please')).toBeVisible()
  await page
    .getByRole('button', { name: /^Latte/ })
    .first()
    .click()
  await page.getByRole('button', { name: 'Send', exact: true }).click()

  // The second phone, in Arabic, sees what the table has.
  const omar = await phone(browser, errors, true)
  await omar.goto(address(tables.T1))
  await expect(omar.locator('html')).toHaveAttribute('dir', 'rtl')
  await expectGoodPage(omar)
  await omar.getByRole('button', { name: 'طاولتك' }).click()
  await expect(omar.getByText('طلبه Layla').first()).toBeVisible()
  await expectGoodPage(omar)

  // The kitchen starts on it, and the phones see that by themselves.
  await page.goto('/pos/kitchen')
  await expect(page.getByText('Well done please')).toBeVisible()

  // Calling the waiter reaches the floor screen.
  await omar.getByRole('button', { name: 'اطلب النادل' }).click()
  await expect(omar.getByText('أبلغنا فريقنا. سيأتي أحدهم إليك.')).toBeVisible()
  await page.goto('/pos')
  const calls = page.getByRole('region', { name: 'From guests’ phones' })
  await expect(calls).toContainText('Table T1 calls a waiter')
  await expectGoodPage(page)
  await calls.getByRole('button', { name: 'Done' }).click()
  // The box itself stays: it also holds the button that pauses orders from the tables.
  await expect(calls.getByText('calls a waiter')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('the owner sets up the online shop and somebody orders a delivery', async ({ page, browser }) => {
  const errors: string[] = []
  const { company } = await venue(page)
  await page.goto('/settings/guest-ordering')
  await page.getByRole('switch', { name: 'Take orders online' }).click()
  await page.getByRole('switch', { name: 'Delivery', exact: true }).click()
  await page.getByRole('button', { name: 'Add an area' }).click()
  await page.getByLabel('Area', { exact: true }).fill('Marina')
  await page.getByLabel('Area in Arabic').fill('المارينا')
  await page.getByLabel('Delivery fee').fill('10')
  await page.getByRole('button', { name: 'Save', exact: true }).last().click()
  await expect(page.getByRole('img', { name: 'QR code of your online shop' })).toBeVisible()
  await expectGoodPage(page)

  const guest = await phone(browser, errors)
  await guest.goto(`/order/${company.branchId}`)
  await expect(guest.getByRole('heading', { name: 'Palm Kitchen' })).toBeVisible()
  // No alcohol goes out of the door.
  await expect(dish(guest, 'Mojito')).toHaveCount(0)
  await dish(guest, 'Latte').click()
  await dialog(guest).getByRole('button', { name: /^Add/ }).click()
  await guest.getByRole('button', { name: /^See your order/ }).click()
  await dialog(guest).getByRole('button', { name: 'Delivery' }).click()
  await dialog(guest).getByLabel('Your name').fill('Noor')
  await dialog(guest).getByLabel('Mobile number').fill('050 333 3333')
  await dialog(guest).getByLabel('Building, flat and street').fill('Tower 3, flat 1204')
  await expectGoodPage(guest)
  await dialog(guest)
    .getByRole('button', { name: /^Place the order · AED\s30\.00/ })
    .click()
  await expect(guest.getByText(/Order \d+ is with the kitchen/)).toBeVisible()
  await expectGoodPage(guest)

  // Outside the opening hours an order is still taken, for later only.
  const {
    paused: _paused,
    url: _url,
    ...shop
  } = await api(page.request, guestOrderingApi.getShop, {
    branchId: company.branchId,
  })
  const hour = (ahead: number) => {
    const at = new Date(Date.now() + ahead * 3_600_000)
    return new Intl.DateTimeFormat('en-GB', { timeStyle: 'short', timeZone: 'Asia/Dubai' }).format(at)
  }
  await api(page.request, guestOrderingApi.saveShop, {
    body: { ...shop, openFrom: hour(2), openTo: hour(5) },
    branchId: company.branchId,
  })
  await guest.reload()
  await expect(guest.getByText(/We are closed now/)).toBeVisible()
  await dish(guest, 'Latte').click()
  await dialog(guest).getByRole('button', { name: /^Add/ }).click()
  await guest.getByRole('button', { name: /^See your order/ }).click()
  const place = dialog(guest).getByRole('button', { name: /^Place the order/ })
  await expect(place).toBeDisabled()
  const wanted = new Date(Date.now() + 3 * 3_600_000 + 4 * 3_600_000).toISOString().slice(0, 16)
  await dialog(guest)
    .getByLabel(/^For later/)
    .fill(wanted)
  await place.click()
  await expect(guest.getByText(/Wanted at/)).toBeVisible()

  await api(page.request, guestOrderingApi.pauseShop, { body: { paused: true }, branchId: company.branchId })
  await guest.reload()
  await expect(guest.getByText(/too busy for online orders/)).toBeVisible()

  await useArabic(page)
  await page.goto('/settings/guest-ordering')
  await expect(page.getByRole('heading', { name: 'طلب الضيوف' })).toBeVisible()
  await expectGoodPage(page)
  expect(errors).toEqual([])
})

test('a tablet at the counter takes an order and starts over', async ({ page, browser }) => {
  const errors: string[] = []
  const { company } = await venue(page)
  await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' } })
  const { pairingCode } = await api(page.request, identityApi.createDevice, {
    body: { name: 'Counter tablet', kind: 'waiter' },
    branchId: company.branchId,
  })
  const tablet = await (await browser.newContext({ viewport: { width: 800, height: 1280 } })).newPage()
  tablet.on('pageerror', (e) => errors.push(String(e)))
  await tablet.goto('/kiosk')
  await expect(tablet.getByText('This tablet is not connected yet.', { exact: false })).toBeVisible()
  await tablet.getByRole('link', { name: 'Connect this tablet' }).click()
  await tablet.getByLabel('Pairing code').fill(pairingCode)
  await tablet.getByRole('button', { name: 'Connect' }).click()
  await expect(tablet.getByText('Nobody has a PIN yet.', { exact: false })).toBeVisible()
  await tablet.goto('/kiosk')
  // Somebody seated brings everything into reach; the next guest starts at full height again.
  const height = async () => (await dish(tablet, 'Latte').boundingBox())?.y ?? 0
  await expect(dish(tablet, 'Latte')).toBeVisible()
  const high = await height()
  await tablet.getByRole('button', { name: 'Bring it lower' }).click()
  expect(await height()).toBeGreaterThan(high + 300)
  await dish(tablet, 'Latte').click()
  await dialog(tablet).getByRole('button', { name: /^Add/ }).click()
  await tablet.getByRole('button', { name: /^See your order/ }).click()
  await dialog(tablet).getByLabel('Your name').fill('Sami')
  await dialog(tablet)
    .getByRole('button', { name: /^Order ·/ })
    .click()
  await expect(tablet.getByText('Please pay at the counter.')).toBeVisible()
  // With a payment company connected, the code of this bill is on the screen to pay by phone.
  await expect(tablet.getByText('Or scan to pay with your phone')).toBeVisible()
  await expect(tablet.locator('svg[data-qr]')).toHaveAttribute('data-qr', /\/bill\//)
  await expectGoodPage(tablet)
  await tablet.getByRole('button', { name: 'Next guest' }).click()
  await expect(dish(tablet, 'Latte')).toBeVisible()
  await expect(tablet.getByRole('button', { name: /^See your order/ })).toHaveCount(0)
  await expect(tablet.getByRole('button', { name: 'Bring it lower' })).toBeVisible()
  expect(errors).toEqual([])
})

test('a guest pays from the phone, with a tip, and keeps the receipt', async ({ page, browser }) => {
  const errors: string[] = []
  const { company, tables, address } = await venue(page)
  await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' } })
  await api(page.request, guestOrderingApi.saveSettings, {
    body: { defaultMode: 'pay' },
    branchId: company.branchId,
  })
  const guest = await phone(browser, errors)
  await guest.goto(address(tables.T1))
  await dish(guest, 'Latte').click()
  await dialog(guest).getByRole('button', { name: /^Add/ }).click()
  await guest.getByRole('button', { name: /^See your order/ }).click()
  await dialog(guest)
    .getByRole('button', { name: /^Send to the kitchen/ })
    .click()

  await guest.getByRole('button', { name: 'Pay on your phone' }).click()
  await dialog(guest).getByRole('button', { name: '5', exact: true }).click()
  await expectGoodPage(guest)
  await dialog(guest)
    .getByRole('button', { name: /^Pay AED\s25\.00/ })
    .click()
  // The gateway's own page, here the practice one.
  await guest.getByRole('button', { name: 'Pay', exact: false }).first().click()
  await expect(guest.getByText(/Paid AED\s25\.00/)).toBeVisible()
  await expect(guest.getByText('The bill is paid.', { exact: false })).toBeVisible()
  await expectGoodPage(guest)

  // The receipt is asked for where the connection is bad: it offers another try.
  await guest.context().route('**/api/guest/receipt/**', (route) => route.abort())
  const [receipt] = await Promise.all([
    guest.waitForEvent('popup'),
    guest.getByRole('link', { name: 'Open the receipt' }).click(),
  ])
  await expect(receipt.getByText('No connection.', { exact: false })).toBeVisible()
  await guest.context().unroute('**/api/guest/receipt/**')
  await receipt.getByRole('button', { name: 'Try again' }).click()
  await expect(receipt.getByText('Latte')).toBeVisible()
  await expectGoodPage(receipt)
  expect(errors).toEqual([])
})

for (const arabic of [false, true]) {
  test(`the bill shows its charges and adds up, on the phone and on the till (${arabic ? 'ar' : 'en'})`, async ({
    page,
    browser,
  }) => {
    const words = arabic
      ? { dish: 'لاتيه', add: /^أضف/, cart: /^اعرض/, send: /^أرسل/, table: 'طاولتك', service: 'رسوم الخدمة' }
      : {
          dish: 'Latte',
          add: /^Add/,
          cart: /^See your order/,
          send: /^Send to the kitchen/,
          table: 'Your table',
          service: 'Service charge',
        }
    const { company, tables, address } = await venue(page)
    await api(page.request, identityApi.updateCompany, {
      body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
    })
    // Charges on top of menu prices, as a hotel restaurant writes them.
    await api(page.request, taxApi.saveFeeSettings, {
      body: {
        validFrom: new Date().toISOString().slice(0, 10),
        serviceChargeBp: 1000,
        serviceChargeChannels: ['table_qr', 'waiter'],
        municipalityFeeBp: 700,
        feeOnServiceCharge: false,
        vatOnFee: false,
        priceBasis: 'vat_inclusive',
        acceptServiceChargeWarning: true,
      },
      branchId: company.branchId,
    })
    const errors: string[] = []
    const guest = await phone(browser, errors, arabic)
    await guest.goto(address(tables.T1))
    await dish(guest, words.dish).click()
    await dialog(guest).getByRole('button', { name: words.add }).click()
    await guest.getByRole('button', { name: words.cart }).click()
    await dialog(guest).getByRole('button', { name: words.send }).click()
    await guest.getByRole('button', { name: words.table }).click()
    await expect(guest.getByText(words.service)).toBeVisible()
    await expectGoodPage(guest)

    const { orders } = await api(page.request, orderingApi.board, { branchId: company.branchId })
    const order = await api(page.request, orderingApi.order, {
      params: { id: orders[0]?.id ?? '' },
      branchId: company.branchId,
    })
    const check = order.checks[0]
    const lines = check?.lines.reduce((sum, l) => sum + l.amountFils, 0) ?? 0
    const { added } = billRows(lines as Fils, check?.totals as Order['totals'])
    // Service, fee and the VAT on them, and with the dishes they come to the total to the fils.
    expect(added.map((r) => r.kind)).toEqual(['service', 'municipality', 'vat'])
    expect(lines + added.reduce((sum, r) => sum + r.fils, 0)).toBe(check?.totals.totalFils)

    if (arabic) await useArabic(page)
    await page.goto(`/pos/pay/${check?.id}`)
    await expect(page.getByText(words.service)).toBeVisible()
    await page.setViewportSize(PHONE)
    await expectGoodPage(page)
    expect(errors).toEqual([])
  })
}

test('the floor pauses table orders and the guest is told, in Arabic', async ({ page, browser }) => {
  const errors: string[] = []
  const { tables, address } = await venue(page)
  const guest = await phone(browser, errors, true)
  await guest.goto(address(tables.T1))
  // The switch is offered where phones have ordered lately.
  await dish(guest, 'لاتيه').click()
  await dialog(guest).getByRole('button', { name: /^أضف/ }).click()
  await guest.getByRole('button', { name: /^اعرض/ }).click()
  await dialog(guest).getByRole('button', { name: /^أرسل/ }).click()
  await expect(dialog(guest)).toHaveCount(0)

  await page.goto('/pos')
  await page.getByRole('button', { name: 'Pause table orders' }).click()
  await expect(page.getByRole('button', { name: 'Take table orders again' })).toBeVisible()
  await expectGoodPage(page)
  await expect(guest.getByText('لا نستقبل الطلبات من هنا مؤقتًا.', { exact: false })).toBeVisible({
    timeout: 15_000,
  })
  await expectGoodPage(guest)
  await page.getByRole('button', { name: 'Take table orders again' }).click()
  await expect(guest.getByText('لا نستقبل الطلبات من هنا مؤقتًا.', { exact: false })).toHaveCount(0, {
    timeout: 15_000,
  })
  expect(errors).toEqual([])
})

test('a phone from before cascade layers still gets a styled menu', async ({ page, browser }) => {
  const { tables, address } = await venue(page)
  const old = await phone(browser, [])
  await old.goto(address(tables.T1))
  await expect(dish(old, 'Latte')).toBeVisible()
  // Chrome 90 skips whatever is inside @layer, so there must be none, and a height it can read comes before dvh.
  const sheets = await old.evaluate(async () => {
    const links = [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')]
    return Promise.all(links.map(async (l) => (await fetch(l.href)).text()))
  })
  const css = sheets.join('')
  expect(css.length).toBeGreaterThan(5_000)
  expect(css).not.toContain('@layer')
  expect(css).toContain('min-height:100vh;min-height:100dvh')
  // Without the layers the page still looks as it should: the buttons have their size and colour.
  await expect(dish(old, 'Latte')).not.toHaveCSS('padding-top', '0px')
  await expectGoodPage(old)
  await old.screenshot({ path: '.data/shots/guest-without-layers.png' })
})

test('a first-time guest states an allergy, and the kitchen is told', async ({ page, browser }) => {
  const errors: string[] = []
  const { company, tables, address } = await venue(page)
  const guest = await phone(browser, errors)
  await guest.goto(address(tables.T1))
  await guest.getByRole('button', { name: 'I have an allergy' }).click()
  await dialog(guest).getByRole('button', { name: 'Milk', exact: true }).click()
  // Nothing is taken without their yes.
  await expect(dialog(guest).getByRole('button', { name: 'Done' })).toBeDisabled()
  await dialog(guest).getByRole('checkbox').check()
  await expectGoodPage(guest)
  await dialog(guest).getByRole('button', { name: 'Done' }).click()
  await expect(guest.getByRole('button', { name: 'Allergic to: Milk' })).toBeVisible()
  await dish(guest, 'Latte').click()
  await expect(dialog(guest)).toContainText('You told us you are allergic')
  await dialog(guest).getByRole('checkbox').check()
  await dialog(guest).getByRole('button', { name: /^Add/ }).click()
  await guest.getByRole('button', { name: /^See your order/ }).click()
  await dialog(guest)
    .getByRole('button', { name: /^Send to the kitchen/ })
    .click()
  await expect(guest.getByText(/is with the kitchen/)).toBeVisible()
  await page.goto('/pos/kitchen')
  await expect(page.getByRole('button', { name: /I saw the allergy/ })).toBeVisible()
  await expect(page.getByRole('article').first()).toContainText('milk')
  expect(errors).toEqual([])
  expect(company.branchId).toBeTruthy()
})

test('an extra can be taken twice on the guest’s phone', async ({ page, browser }) => {
  const { company, tables, address } = await venue(page)
  const guest = await phone(browser, [])
  await guest.goto(address(tables.T1))
  await dish(guest, 'Margherita').click()
  await dialog(guest)
    .getByRole('button', { name: /^Extra cheese/ })
    .click()
  await dialog(guest).getByRole('button', { name: 'One more Extra cheese' }).click()
  // The menu allows two of it, and no more.
  await expect(dialog(guest).getByRole('button', { name: 'One more Extra cheese' })).toBeDisabled()
  await expectGoodPage(guest)
  await expect(dialog(guest).getByRole('button', { name: 'Add · AED 59.00' })).toBeVisible()
  await dialog(guest).getByRole('button', { name: /^Add/ }).click()
  await guest.getByRole('button', { name: /^See your order/ }).click()
  await expect(dialog(guest)).toContainText('2× Extra cheese')
  await dialog(guest)
    .getByRole('button', { name: /^Send to the kitchen/ })
    .click()
  await expect(guest.getByText(/is with the kitchen/)).toBeVisible()
  const { orders } = await api(page.request, orderingApi.board, { branchId: company.branchId })
  const order = await api(page.request, orderingApi.order, {
    params: { id: orders[0]?.id ?? '' },
    branchId: company.branchId,
  })
  expect(order.lines[0]?.options.find((o) => o.name === 'Extra cheese')?.qty).toBe(2)
})

test('an allergy said after ordering reaches the kitchen screen, and the phone only then says so', async ({
  page,
  browser,
}) => {
  const { company, tables, address } = await venue(page)
  const guest = await phone(browser, [])
  await guest.goto(address(tables.T1))
  await dish(guest, 'Latte').click()
  await dialog(guest).getByRole('button', { name: /^Add/ }).click()
  await guest.getByRole('button', { name: /^See your order/ }).click()
  await dialog(guest)
    .getByRole('button', { name: /^Send to the kitchen/ })
    .click()
  await expect(guest.getByText(/is with the kitchen/)).toBeVisible()
  // The cook has the ticket in front of them and has seen nothing to warn of.
  await page.goto('/pos/kitchen')
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByRole('button', { name: /I saw the allergy/ })).toHaveCount(0)

  const tell = async (allergen: string) => {
    await guest.getByRole('button', { name: /^(I have an allergy|Allergic to:)/ }).click()
    await dialog(guest).getByRole('button', { name: allergen, exact: true }).click()
    const consent = dialog(guest).getByRole('checkbox')
    if (!(await consent.isChecked())) await consent.check()
    await dialog(guest).getByRole('button', { name: 'Done' }).click()
  }
  // No connection: it is not said to be told, and they are asked to speak up.
  await guest.route('**/api/guest/allergies', (route) => route.abort())
  await tell('Milk')
  await expect(guest.getByText('This has not reached the kitchen. Please tell our staff now.')).toBeVisible()
  await expect(guest.getByText('Our kitchen and staff have been told.')).toHaveCount(0)
  await expectGoodPage(guest)

  await guest.unroute('**/api/guest/allergies')
  await guest.getByRole('button', { name: 'Send it again' }).click()
  await expect(guest.getByText('Our kitchen and staff have been told.')).toBeVisible()
  await expect(page.getByRole('button', { name: /I saw the allergy/ })).toBeVisible()
  await expect(page.getByRole('article')).toContainText('milk')
  const { orders } = await api(page.request, orderingApi.board, { branchId: company.branchId })
  expect(orders).toHaveLength(1)
})

test('an answer lost on the way, and the page loaded anew, orders nothing twice', async ({
  page,
  browser,
}) => {
  const { company, tables, address } = await venue(page)
  const guest = await phone(browser, [])
  await guest.goto(address(tables.T1))
  const basket = async () => {
    await dish(guest, 'Latte').click()
    await dialog(guest).getByRole('button', { name: /^Add/ }).click()
    await guest.getByRole('button', { name: /^See your order/ }).click()
  }
  const send = () =>
    dialog(guest)
      .getByRole('button', { name: /^Send to the kitchen/ })
      .click()
  // The venue takes the order, and the phone never hears of it.
  const cut = () =>
    guest.route('**/api/guest/orders', async (route) => {
      await route.fetch()
      await route.abort()
    })
  const dishes = async () => {
    const { orders } = await api(page.request, orderingApi.board, { branchId: company.branchId })
    expect(orders).toHaveLength(1)
    const order = await api(page.request, orderingApi.order, {
      params: { id: orders[0]?.id ?? '' },
      branchId: company.branchId,
    })
    return order.lines.reduce((sum, l) => sum + l.qty / 1000, 0)
  }

  await basket()
  await cut()
  await send()
  await expect(dialog(guest).getByRole('alert')).toBeVisible()
  await guest.unroute('**/api/guest/orders')
  await guest.reload()
  // Asked of the venue on loading: it is there, so the basket is empty and says sent.
  await expect(guest.getByText(/is with the kitchen/)).toBeVisible()
  await expect(guest.getByRole('button', { name: /^See your order/ })).toHaveCount(0)
  expect(await dishes()).toBe(1)

  // A second tap without loading anew is the same basket.
  await guest.getByRole('button', { name: 'Menu', exact: true }).click()
  await basket()
  await cut()
  await send()
  await expect(dialog(guest).getByRole('alert')).toBeVisible()
  await guest.unroute('**/api/guest/orders')
  await send()
  await expect(guest.getByRole('button', { name: /^See your order/ })).toHaveCount(0)
  expect(await dishes()).toBe(2)
})

test('a set meal says what it contains, and what each choice would add', async ({ page, browser }) => {
  const { tables, address } = await venue(page)
  const guest = await phone(browser, [])
  await guest.goto(address(tables.T1))
  // The card in the menu: what is in it whatever is chosen. The main of this set is always the pizza.
  await expect(dish(guest, 'Lunch set')).toContainText(/Contains: .*Milk/)
  await dish(guest, 'Lunch set').click()
  const line = dialog(guest).getByTestId('contains')
  await expect(line).toContainText(/Contains: .*Gluten/)
  await expect(line).toContainText(/Contains: .*Milk/)
  await expect(dialog(guest).getByRole('button', { name: /^Latte/ })).toContainText('Contains: Milk')
  await expect(dialog(guest).getByRole('button', { name: /^Mojito/ })).not.toContainText('Contains')
  await expectGoodPage(guest)
})

test('a new code for a table stops a phone that scanned the old one', async ({ page, browser }) => {
  const { company, tables, address } = await venue(page)
  const guest = await phone(browser, [])
  await guest.goto(address(tables.T1))
  await expect(dish(guest, 'Latte')).toBeVisible()
  await api(page.request, floorApi.replaceCode, {
    params: { id: tables.T1 },
    branchId: company.branchId,
    body: { endVisits: true },
  })
  await expect(guest.getByText(/This table has a new code/)).toBeVisible({ timeout: 10_000 })
  await expect(dish(guest, 'Latte')).toHaveCount(0)
})

test('the menu filter calls a dish free of milk only where it was checked, and asks otherwise', async ({
  page,
  browser,
}) => {
  const { tables, address } = await venue(page)
  const guest = await phone(browser, [])
  await guest.goto(address(tables.T1))
  await guest.getByRole('button', { name: 'Filter' }).click()
  // The venue states halal for nothing, so it is not offered.
  await expect(dialog(guest).getByRole('button', { name: 'Halal' })).toHaveCount(0)
  await dialog(guest).getByRole('button', { name: 'Milk', exact: true }).click()
  await expectGoodPage(guest)
  await dialog(guest).getByRole('button', { name: 'Show' }).click()
  await expect(dish(guest, 'Margherita')).toHaveCount(0)
  await expect(dish(guest, 'Latte')).toHaveCount(0)
  await expect(guest.getByText(/dishes left out/)).toBeVisible()
  await guest.getByRole('button', { name: 'Filter' }).click()
  await dialog(guest).getByRole('button', { name: 'Milk', exact: true }).click()
  await dialog(guest).getByRole('button', { name: 'Gluten', exact: true }).click()
  await dialog(guest).getByRole('button', { name: 'Show' }).click()
  // Nobody has checked the milk choices, so the latte is not called free of gluten.
  await expect(dish(guest, 'Latte')).toContainText('Ask us')
  await expect(dish(guest, 'Mojito')).not.toContainText('Ask us')
})

test('a table menu leaves drink out until the owner lets guests order it themselves', async ({
  page,
  browser,
}) => {
  const company = await signUp(page, { alcoholLicensed: true })
  const { tables } = await stockVenue(company)
  const cards = await api(page.request, floorApi.qrCards, { branchId: company.branchId })
  const guest = await phone(browser, [])
  await guest.goto(new URL(cards.find((c) => c.tableId === tables.T1)?.url ?? '').pathname)
  await expect(dish(guest, 'Latte')).toBeVisible()
  await expect(dish(guest, 'Mojito')).toHaveCount(0)
  await api(page.request, complianceApi.saveServing, {
    body: { alcoholSelfOrder: 'allow' },
    branchId: company.branchId,
  })
  await guest.reload()
  // Shown from now on, whether or not it is an hour it may be served.
  await expect(dish(guest, 'Mojito')).toBeVisible()
})
