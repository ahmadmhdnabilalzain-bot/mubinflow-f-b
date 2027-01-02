import { catalogApi, channelsApi, identityApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { api, expect, expectGoodPage, openFromMenu, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

async function kitchen(page: Page) {
  const owner = await signUp(page)
  await stockVenue(owner)
  await api(page.request, identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  return owner
}

const appBody = {
  app: 'talabat' as const,
  name: 'Talabat',
  mode: 'test' as const,
  vatSeller: 'restaurant' as const,
  rules: {
    autoAccept: false,
    autoMaxFils: 50_000,
    autoMaxCooking: 10,
    autoHoldNotes: true,
    alertAfterMinutes: 2,
    lateAfterMinutes: 10,
    whenCutOff: 'refuse' as const,
    packagingFils: 100,
  },
  terms: { commissionBp: 2_500, commissionOn: 'full_price' as const, feePerOrderFils: 0 },
  pricing: { markupBp: 0, roundToFils: 1 },
}
const addApp = (page: Page, branchId: string) =>
  api(page.request, channelsApi.saveApp, { params: { id: crypto.randomUUID() }, body: appBody, branchId })

test('an app is set up, its order is answered and cooked, and another is typed in', async ({ page }) => {
  await kitchen(page)
  await page.goto('/')
  await openFromMenu(page, 'Sell', 'Delivery apps')
  await expect(page.getByText('No delivery app is set up')).toBeVisible()
  await page.getByRole('link', { name: 'Add an app' }).click()
  await page.getByRole('button', { name: 'Add an app' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('How orders arrive').selectOption('test')
  // Who sells to the guest is never filled in for anybody.
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()
  await dialog.getByLabel('Who sells to the guest').selectOption('restaurant')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Send a test order' }).click()

  await page.getByRole('tab', { name: 'Orders' }).click()
  const card = page.getByRole('article').filter({ hasText: 'Talabat' }).first()
  await card.getByRole('button', { name: 'Accept' }).click()
  await expect(card).toContainText('Being made')
  await card.getByRole('button', { name: 'Food is ready' }).click()
  await expect(card).toContainText('Ready')
  await card.getByRole('button', { name: 'Rider took it' }).click()
  await expect(page.getByRole('region', { name: 'Finished' })).toContainText('Left')

  await page.getByRole('button', { name: 'Type in an order' }).click()
  await dialog.getByLabel('Order number on the tablet').fill('7781')
  await dialog.getByRole('button', { name: /Margherita/ }).click()
  await dialog.getByRole('button', { name: /Latte/ }).click()
  await dialog.getByRole('button', { name: /Send to kitchen/ }).click()
  await expect(page.getByRole('article', { name: 'Talabat 7781' })).toContainText('Kitchen number')
  await expectGoodPage(page)

  await page.getByRole('tab', { name: 'Menu' }).click()
  await page.getByRole('button', { name: 'Change Margherita' }).click()
  await dialog.getByLabel('Own price on this app').fill('52')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('row', { name: /Margherita/ })).toContainText('52.00')
  await expectGoodPage(page)
})

test('a new order calls the staff without getting in the way of a sale', async ({ page }) => {
  const owner = await kitchen(page)
  await addApp(page, owner.branchId)
  const { apps } = await api(page.request, channelsApi.apps, { branchId: owner.branchId })
  await api(page.request, paymentsApi.openShift, {
    body: { drawer: 'Till 1', floatFils: 20_000 },
    branchId: owner.branchId,
  })
  await page.goto('/pos/counter')
  const dish = page.getByRole('button', { name: /^Latte/ }).first()
  await dish.click()
  // The sale is half done: something is ordered, not yet paid, and the keyboard is on the dish.
  const pay = page.getByRole('button', { name: 'Take payment', exact: true })
  await expect(pay).toBeEnabled()
  await dish.focus()
  await api(page.request, channelsApi.testOrder, {
    params: { id: apps[0]?.id ?? '' },
    branchId: owner.branchId,
  })
  const bar = page.getByRole('region', { name: 'New delivery app order' })
  await expect(bar).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(dish).toBeFocused()
  // Nothing of the sale is covered: this click would fail on anything lying over it.
  await pay.click({ trial: true })
  await expectGoodPage(page)
  await bar.getByRole('button', { name: 'Accept' }).click()
  await expect(bar).toBeHidden()
  await expect(pay).toBeEnabled()
})

test('a payout statement is read, matched, and entered into the books', async ({ page }) => {
  const owner = await kitchen(page)
  await addApp(page, owner.branchId)
  const { apps } = await api(page.request, channelsApi.apps, { branchId: owner.branchId })
  const appId = apps[0]?.id ?? ''
  const menu = await api(page.request, channelsApi.menu, { params: { id: appId }, branchId: owner.branchId })
  const margherita = menu.items.find((i) => i.name === 'Margherita')?.menuItemId ?? ''
  const { order } = await api(page.request, channelsApi.typeOrder, {
    body: { appId, code: 'A1', lines: [{ menuItemId: margherita, qty: 1 }] },
    branchId: owner.branchId,
  })
  await api(page.request, channelsApi.handOver, { params: { id: order.id }, branchId: owner.branchId })

  await page.goto('/delivery-apps?tab=payouts')
  await page.getByRole('button', { name: 'Read a statement' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Choose the file' }).click()
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'talabat.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Order ID,Commission,VAT on commission,Net payout\nA1,13.50,0.68,30.82\n'),
  })
  await dialog.getByRole('button', { name: 'Import 1 row' }).click()
  await expect(page.getByRole('listitem').filter({ hasText: 'Commission above the contract' })).toBeVisible()
  await expect(page.getByLabel('Message to send to the app')).toHaveValue(/A1/)
  await page.getByRole('button', { name: 'Enter into the books' }).click()
  await page.getByRole('button', { name: 'Accept as cost' }).first().click()
  await expect(page.getByText('Accepted as cost', { exact: true }).first()).toBeVisible()
  await expectGoodPage(page)

  await page.getByRole('tab', { name: 'Profit' }).click()
  await expect(page.getByRole('row', { name: /Talabat/ })).toBeVisible()
  const ads = page.getByTestId('ads')
  await ads.getByLabel('Amount').fill('150')
  await ads.getByRole('button', { name: 'Add' }).click()
  await expect(ads.getByRole('cell', { name: '150.00' })).toBeVisible()
  await expectGoodPage(page)
  await ads.getByRole('button', { name: 'Take back' }).click()
  await expect(ads.getByRole('cell', { name: '-150.00' })).toBeVisible()
})

test('a driver takes an order out and hands in the cash, and the guest can follow it', async ({ page }) => {
  const owner = await kitchen(page)
  await addApp(page, owner.branchId)
  const { apps } = await api(page.request, channelsApi.apps, { branchId: owner.branchId })
  const appId = apps[0]?.id ?? ''
  const menu = await api(page.request, channelsApi.menu, { params: { id: appId }, branchId: owner.branchId })
  await api(page.request, channelsApi.typeOrder, {
    body: {
      appId,
      code: 'D1',
      ownDelivery: true,
      address: 'Villa 12, Al Wasl Road',
      lines: [{ menuItemId: menu.items.find((i) => i.name === 'Margherita')?.menuItemId ?? '', qty: 1 }],
    },
    branchId: owner.branchId,
  })

  await page.goto('/drivers?tab=people')
  await page.getByRole('button', { name: 'Add a driver' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name').fill('Bilal')
  // From 2027 nobody is sent out without a rider permit in date.
  await dialog.getByLabel(/Rider permit/).fill('2030-01-01')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('row', { name: /Bilal/ })).toBeVisible()
  await expectGoodPage(page)

  await page.getByRole('tab', { name: 'Deliveries' }).click()
  const card = page.getByRole('article').filter({ hasText: 'Al Wasl' })
  await card.getByLabel('Driver').selectOption({ label: 'Bilal' })
  await card.getByRole('button', { name: 'I have left' }).click()
  await expect(card).toContainText('On the way')
  // The button turns into the main one: look at it once its colour has arrived.
  await card
    .getByRole('button', { name: 'Delivered' })
    .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  await expectGoodPage(page)

  const board = await api(page.request, channelsApi.deliveries, { branchId: owner.branchId })
  const tracking = new URL(board.deliveries[0]?.trackingUrl ?? '').pathname
  const guest = await page.context().newPage()
  await guest.goto(tracking)
  await expect(guest.getByText('Your order is on the way')).toBeVisible()
  await expectGoodPage(guest)
  await guest.close()

  await card.getByRole('button', { name: 'Delivered' }).click()
  await expect(card).toContainText('Cash to hand in')
  // The cash goes into the shift of whoever counts it in.
  await api(page.request, paymentsApi.openShift, {
    body: { drawer: 'Till 1', floatFils: 0 },
    branchId: owner.branchId,
  })
  await page.getByRole('tab', { name: 'Drivers and papers' }).click()
  await page.getByRole('button', { name: /Take the cash/ }).click()
  await dialog.getByLabel('Counted').fill('45')
  await dialog.getByRole('button', { name: 'Take the cash' }).click()
  await expect(page.getByText('Cash taken in', { exact: true })).toBeVisible()
})

test('the delivery pages in Arabic on a phone', async ({ page }) => {
  await useArabic(page)
  await page.setViewportSize({ width: 390, height: 844 })
  const owner = await kitchen(page)
  await addApp(page, owner.branchId)
  const { apps } = await api(page.request, channelsApi.apps, { branchId: owner.branchId })
  await api(page.request, channelsApi.testOrder, {
    params: { id: apps[0]?.id ?? '' },
    branchId: owner.branchId,
  })
  for (const path of [
    '/pos/apps',
    '/delivery-apps',
    '/delivery-apps?tab=menu',
    '/delivery-apps?tab=payouts',
    '/delivery-apps?tab=profit',
    '/delivery-apps?tab=setup',
    '/drivers',
    '/drivers?tab=people',
    '/drivers?tab=couriers',
  ]) {
    await page.goto(path)
    await expect(page.locator('h1')).toBeVisible()
    await page.waitForLoadState('networkidle').catch(() => {})
    await expectGoodPage(page)
  }
})

test('a courier company is added, priced and booked for a paid order', async ({ page }) => {
  const owner = await kitchen(page)
  const branchId = owner.branchId
  const menu = await api(page.request, catalogApi.sellableMenu, { query: { channel: 'waiter' }, branchId })
  const opened = await api(page.request, orderingApi.openOrder, {
    body: {
      channel: 'own_delivery',
      customerName: 'Mona',
      phone: '050 111 2222',
      address: 'Villa 3, Jumeirah',
    },
    branchId,
  })
  const order = await api(page.request, orderingApi.addLines, {
    params: { id: opened.id },
    body: {
      lines: [{ menuItemId: menu.items.find((i) => i.name === 'Latte')?.id ?? '', qty: 1_000 }],
      send: true,
    },
    branchId,
  })
  await api(page.request, paymentsApi.pay, {
    params: { id: order.checks[0]?.id ?? '' },
    body: {
      paymentId: crypto.randomUUID(),
      method: 'bank_transfer',
      amountFils: order.checks[0]?.openFils ?? 0,
      detail: 'Paid online',
    },
    branchId,
  })

  await page.goto('/drivers?tab=couriers')
  await page.getByRole('button', { name: 'Add a courier' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Courier company').selectOption('practice')
  await dialog.getByLabel('Name').fill('Practice riders')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('heading', { name: 'Practice riders' })).toBeVisible()
  await expectGoodPage(page)

  await page.getByRole('tab', { name: 'Deliveries' }).click()
  const card = page.getByRole('article').filter({ hasText: 'Jumeirah' })
  await card.getByRole('button', { name: 'Compare couriers' }).click()
  await card.getByRole('button', { name: /^Book for/ }).click()
  await expect(card).toContainText('Practice riders · Booked')
  await expectGoodPage(page)
  await page.getByRole('tab', { name: 'Courier companies' }).click()
  await expect(page.getByRole('row', { name: /Practice riders/ })).toContainText('Not invoiced yet')
})

test('a driver works from their own phone, and the proof reaches the office', async ({ page }) => {
  const owner = await kitchen(page)
  await addApp(page, owner.branchId)
  const { apps } = await api(page.request, channelsApi.apps, { branchId: owner.branchId })
  const appId = apps[0]?.id ?? ''
  const menu = await api(page.request, channelsApi.menu, { params: { id: appId }, branchId: owner.branchId })
  const { user } = await api(page.request, identityApi.me)
  const driverId = crypto.randomUUID()
  await api(page.request, channelsApi.saveDriver, {
    params: { id: driverId },
    body: { name: 'Bilal', userId: user.id, expires: { rider_permit: '2030-01-01' } },
    branchId: owner.branchId,
  })
  for (const [code, address] of [
    ['P1', 'Villa 12, Al Wasl Road'],
    ['P2', 'Flat 4, Marina Gate'],
  ] as const) {
    const { order } = await api(page.request, channelsApi.typeOrder, {
      body: {
        appId,
        code,
        ownDelivery: true,
        address,
        lines: [{ menuItemId: menu.items.find((i) => i.name === 'Margherita')?.menuItemId ?? '', qty: 1 }],
      },
      branchId: owner.branchId,
    })
    await api(page.request, channelsApi.assign, {
      params: { id: order.orderId ?? '' },
      body: { driverId },
      branchId: owner.branchId,
    })
  }

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/pos/my-deliveries')
  await page.getByRole('button', { name: 'Start work' }).click()
  await expect(page.getByRole('button', { name: 'End work' })).toBeVisible()
  const first = page.getByRole('article').filter({ hasText: 'Al Wasl' })
  await first.getByRole('button', { name: 'I have left' }).click()
  await expect(first).toContainText('On the way')
  await expect(first.getByRole('link', { name: 'Map' })).toHaveAttribute('href', /google\.com\/maps/)
  // The button turns into the main one: look at it once its colour has arrived.
  await first
    .getByRole('button', { name: 'Delivered' })
    .evaluate((el) => Promise.all(el.getAnimations().map((x) => x.finished)))
  await expectGoodPage(page)
  await page.screenshot({ path: '.data/shots/driver-phone.png', fullPage: true })
  await first.getByRole('button', { name: 'Delivered' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Who took it?').fill('Security desk')
  await dialog.getByRole('button', { name: 'Confirm delivery' }).click()
  await expect(first).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'You are carrying' })).toBeVisible()
  await useArabic(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'توصيلاتي' })).toBeVisible()
  await expectGoodPage(page)
  await page.screenshot({ path: '.data/shots/driver-phone-ar.png', fullPage: true })
})

test('a complaint about an app order is logged and followed', async ({ page }) => {
  const owner = await kitchen(page)
  await addApp(page, owner.branchId)
  await page.goto('/delivery-apps?tab=complaints')
  await page.getByRole('button', { name: 'Log a complaint' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Order number on the app').fill('A100')
  await dialog.getByLabel('What was wrong').fill('The drink was missing')
  await dialog.getByLabel('Amount in question').fill('15')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('row', { name: /A100/ })).toContainText('Not sent yet')
  await expectGoodPage(page)
  await useArabic(page)
  await page.reload()
  await expect(page.getByRole('row', { name: /A100/ })).toContainText('لم تُرسل بعد')
  await expectGoodPage(page)
})

for (const lang of ['en', 'ar'] as const) {
  test(`the profit of each dish on an app is shown, worst first (${lang})`, async ({ page }) => {
    const title = lang === 'ar' ? 'كل طبق في كل تطبيق' : 'Each dish on each app'
    const from = lang === 'ar' ? 'العمولة من العقد' : 'commission from the contract'
    const owner = await kitchen(page)
    const { branchId } = owner
    const appId = crypto.randomUUID()
    await api(page.request, channelsApi.saveApp, { params: { id: appId }, body: appBody, branchId })
    await api(page.request, channelsApi.testOrder, { params: { id: appId }, branchId })
    // The practice order arrives by way of the app's own callback.
    await expect
      .poll(async () => (await api(page.request, channelsApi.queue, { branchId })).waiting.length)
      .toBe(1)
    const [order] = (await api(page.request, channelsApi.queue, { branchId })).waiting
    const path = { params: { id: order?.id ?? '' }, branchId }
    await api(page.request, channelsApi.accept, path)
    await api(page.request, channelsApi.handOver, path)

    if (lang === 'ar') await useArabic(page)
    await page.goto('/delivery-apps?tab=profit')
    const dishes = page.getByRole('region', { name: title })
    // No payout file yet, and each dish says so.
    await expect(dishes.getByRole('row').nth(1)).toContainText(from)
    await expectGoodPage(page)
  })
}
