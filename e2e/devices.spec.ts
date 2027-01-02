import { readFileSync } from 'node:fs'
import { devicesApi, identityApi, paymentsApi } from '@mubinflow/contracts'
import type { Browser, Page } from '@playwright/test'
import { type FakePrinter, fakePrinter, readPage } from '../apps/bridge/test/fake-printer.ts'
import { bridgeFor } from './support/bridge.ts'
import {
  api,
  expect,
  expectGoodPage,
  openFromMenu,
  type SignedUp,
  signUp,
  test,
  useArabic,
} from './support/fixtures.ts'
import { giveBarcode, stockVenue } from './support/venue.ts'

const PHONE = { width: 390, height: 844 }

async function venue(page: Page) {
  const company = await signUp(page)
  return { company, ...(await stockVenue(company)) }
}

/** A printer and a bridge set up through the API, for journeys that are not about setting them up. */
async function hardware(page: Page, company: SignedUp, printer: FakePrinter, server: string) {
  const { pairingCode } = await api(page.request, identityApi.createDevice, {
    body: { name: 'Back office PC', kind: 'bridge' },
    branchId: company.branchId,
  })
  await api(page.request, devicesApi.addPeripheral, {
    branchId: company.branchId,
    body: {
      kind: 'printer',
      name: 'Kitchen printer',
      connection: 'network',
      address: printer.address,
      routes: [{ use: 'kitchen' }, { use: 'receipt' }],
    },
  })
  return bridgeFor(server, pairingCode)
}

/** A paired till with a cashier signed in. */
async function tillScreen(owner: Page, browser: Browser, branchId: string) {
  await api(owner.request, identityApi.createUser, {
    body: {
      name: 'Sara',
      pin: '2468',
      language: 'en',
      roles: [{ branchId, builtinRole: 'waiter', roleId: null }],
    },
  })
  const { pairingCode } = await api(owner.request, identityApi.createDevice, {
    body: { name: 'Front till', kind: 'till' },
    branchId,
  })
  const context = await browser.newContext({ viewport: { width: 1024, height: 768 } })
  const page = await context.newPage()
  await page.goto('/device')
  await page.getByLabel('Pairing code').fill(pairingCode)
  await page.getByRole('button', { name: 'Connect' }).click()
  await page.getByRole('button', { name: 'Sara' }).click()
  await page.keyboard.type('2468')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/pos\/till$/)
  return page
}

const item = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name}`) })
const send = (page: Page) => page.getByRole('button', { name: 'Send', exact: true })

test('a manager connects a computer, adds a printer and sees it print a test page', async ({
  page,
  baseURL,
}) => {
  await venue(page)
  const printer = await fakePrinter()
  await page.goto('/')
  await openFromMenu(page, 'Settings', 'Printers and hardware')
  await expect(page.getByText('Nothing set up yet')).toBeVisible()
  await expectGoodPage(page)

  await page.getByRole('button', { name: 'Connect a computer' }).click()
  await page.getByLabel('Name of the computer').fill('Back office PC')
  await page.getByRole('button', { name: 'Next' }).click()
  const command = (await page.getByTestId('bridge-command').textContent()) ?? ''
  const bridge = await bridgeFor(baseURL ?? '', command.match(/--code (\d{8})/)?.[1] ?? '')
  await page.getByRole('button', { name: 'Close' }).last().click()
  await expect(page.getByText('Connected', { exact: true })).toBeVisible({ timeout: 15_000 })

  await page.getByRole('button', { name: 'Add a device' }).first().click()
  const panel = page.getByRole('dialog', { name: 'Add a device' })
  await panel.getByLabel('Name', { exact: true }).fill('Counter printer')
  await panel.getByLabel('Address, port or name').fill(printer.address)
  await panel.getByLabel('Cash drawer is plugged into it').click()
  await panel.getByLabel('Receipts').click()
  await panel.getByLabel('Kitchen tickets').click()
  await expectGoodPage(page)
  await panel.getByRole('button', { name: 'Save' }).click()

  const row = page.getByRole('row', { name: /Counter printer/ })
  await row.getByRole('button', { name: 'Test' }).click()
  await expect.poll(() => printer.pages.length).toBe(1)
  expect(readPage(printer.pages[0] as Buffer)).toMatchObject({ width: 576, cut: true })
  await expect(row).toContainText('Ready')

  await row.getByRole('button', { name: 'Open drawer' }).click()
  await page.getByLabel('Why').fill('Change for a guest')
  await page.getByRole('dialog').getByRole('button', { name: 'Open drawer' }).click()
  await expect.poll(() => printer.pages.length).toBe(2)
  expect(readPage(printer.pages[1] as Buffer).drawer).toBe(true)

  await page.setViewportSize(PHONE)
  await page.reload()
  await expect(page.getByRole('row', { name: /Counter printer/ })).toBeVisible()
  await expectGoodPage(page)
  await useArabic(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'الطابعات والأجهزة' })).toBeVisible()
  await expectGoodPage(page)
  await bridge.stop()
  printer.close()
})

test('a printer that fails is shown on the till, and the page prints when it is back', async ({
  page,
  baseURL,
}) => {
  const { company } = await venue(page)
  const printer = await fakePrinter()
  const bridge = await hardware(page, company, printer, baseURL ?? '')
  await printer.unplug()
  await page.goto('/pos')
  await item(page, 'T1').click()
  await item(page, 'Latte').click()
  await send(page).click()

  const alert = page.getByRole('alert').filter({ hasText: 'Not printed' })
  await expect(alert).toContainText('Kitchen printer', { timeout: 15_000 })
  await alert.getByRole('button', { name: 'Show it' }).click()
  const dialog = page.getByRole('dialog', { name: 'Page to print' })
  await expectGoodPage(page)

  await printer.plugIn()
  await dialog.getByRole('button', { name: 'Print again' }).click()
  await expect.poll(() => printer.pages.length).toBe(1)
  await expect(alert).toHaveCount(0)
  await bridge.stop()
  printer.close()
})

test('the guest sees the order on the customer screen as it is rung up, in both languages', async ({
  page,
  browser,
}) => {
  const { company } = await venue(page)
  const till = await tillScreen(page, browser, company.branchId)
  const screen = await till.context().newPage()
  await screen.goto('/display')
  await screen.getByRole('link', { name: 'Front till' }).click()
  await expect(screen.getByText('Welcome')).toBeVisible()
  await expectGoodPage(screen)

  await till.goto('/pos')
  await item(till, 'T2').click()
  await item(till, 'Latte').click()
  await item(till, 'Latte').click()
  const lines = screen.getByRole('list', { name: 'Your order' })
  // Two of the same drink are one line of two.
  await expect(lines.getByRole('listitem')).toHaveText(/2 ×.*Latte/s)
  await expectGoodPage(screen)
  await useArabic(screen)
  await screen.reload()
  await expect(screen.getByRole('listitem').first()).toContainText('لاتيه')
  await expectGoodPage(screen)
  await till.context().close()
})

test('the guest chooses a tip on their own screen and the till takes it over', async ({ page, browser }) => {
  const { company } = await venue(page)
  const till = await tillScreen(page, browser, company.branchId)
  const screen = await till.context().newPage()
  await screen.goto('/display')
  await screen.getByRole('link', { name: 'Front till' }).click()

  await till.goto('/pos')
  await item(till, 'T4').click()
  await item(till, 'Latte').click()
  await send(till).click()
  await item(till, 'T4').click()
  await till.getByRole('button', { name: 'Bill', exact: true }).click()
  await till.getByRole('link', { name: 'Take payment' }).click()
  await till.getByRole('button', { name: 'Ask the guest' }).click()

  await expect(screen.getByText('Would you like to leave a tip')).toBeVisible()
  await expectGoodPage(screen)
  await screen.getByRole('button', { name: /^15%/ }).click()
  // The till's question closes by itself, with the guest's answer in the tip.
  await expect(till.getByRole('dialog')).toHaveCount(0)
  await expect(till.getByLabel('Another tip')).toHaveValue('3.00')
  // Asked again, it waits for an answer to this question: the one before is not given twice.
  await till.getByRole('button', { name: 'Ask the guest' }).click()
  await till.waitForTimeout(2_500)
  await expect(till.getByRole('dialog')).toBeVisible()
  await till.context().close()
})

test('a screen paired as the customer screen goes straight to it', async ({ page, browser }) => {
  const { company } = await venue(page)
  const { pairingCode } = await api(page.request, identityApi.createDevice, {
    body: { name: 'Facing screen', kind: 'customer_display' },
    branchId: company.branchId,
  })
  const context = await browser.newContext({ viewport: PHONE })
  const screen = await context.newPage()
  await screen.goto('/display')
  await screen.getByRole('link', { name: 'Connect this screen' }).click()
  await screen.getByLabel('Pairing code').fill(pairingCode)
  await screen.getByRole('button', { name: 'Connect' }).click()
  await expect(screen.getByText('No till is connected yet')).toBeVisible()
  await expectGoodPage(screen)
  await context.close()
})

test('a till keeps its open order through a reload without a connection', async ({ page, browser }) => {
  const { company } = await venue(page)
  const till = await tillScreen(page, browser, company.branchId)
  await till.goto('/pos')
  await item(till, 'T3').click()
  await item(till, 'Latte').click()
  await till.evaluate(() => navigator.serviceWorker.ready)
  // Loaded once more, now through the part of the app that keeps it.
  await till.reload()
  await expect(send(till)).toBeEnabled()

  await till.context().setOffline(true)
  await till.reload()
  await expect(send(till)).toBeEnabled()
  await expect(till.getByRole('complementary')).toContainText('Latte')
  await expect(
    till
      .getByRole('status')
      .filter({ hasText: /connection|offline/i })
      .first(),
  ).toBeVisible()

  await till.context().setOffline(false)
  await send(till).click()
  await expect(item(till, 'T3')).toContainText('Ordered')
  await till.context().close()
})

test('a weight label is printed and read back by the scanner on the order', async ({ page, baseURL }) => {
  const { company, menu } = await venue(page)
  await giveBarcode(company, menu.items.steak, '42')
  const printer = await fakePrinter()
  const bridge = await hardware(page, company, printer, baseURL ?? '')
  await api(page.request, devicesApi.addPeripheral, {
    branchId: company.branchId,
    body: {
      kind: 'printer',
      name: 'Labels',
      connection: 'network',
      address: printer.address,
      widthDots: 384,
      routes: [{ use: 'label' }],
    },
  })
  await api(page.request, devicesApi.addPeripheral, {
    branchId: company.branchId,
    body: { kind: 'scale', name: 'Deli scale', connection: 'test' },
  })
  await page.goto('/pos/labels')
  await page.getByRole('button', { name: 'Read the scale' }).click()
  await expect(page.getByLabel('Weight in grams')).toHaveValue('350', { timeout: 10_000 })
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Print label' }).click()
  await expect.poll(() => printer.pages.length).toBe(1)
  expect(readPage(printer.pages[0] as Buffer).width).toBe(384)

  // A scanner types the digits of that label and presses Enter. 21, number 00042, 00350 grams and a check digit.
  await page.goto('/pos')
  await item(page, 'T4').click()
  await expect(page.getByRole('heading', { name: /T4/ })).toBeVisible()
  await page.keyboard.type('2100042003507')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('complementary')).toContainText('Steak')
  await expect(page.getByRole('complementary')).toContainText('350 g')
  await bridge.stop()
  printer.close()
})

test('cash at the counter prints the receipt and opens the drawer', async ({ page, baseURL }) => {
  const { company } = await venue(page)
  await api(page.request, identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  const printer = await fakePrinter()
  const bridge = await hardware(page, company, printer, baseURL ?? '')
  await api(page.request, devicesApi.addPeripheral, {
    branchId: company.branchId,
    body: {
      kind: 'printer',
      name: 'Counter printer',
      connection: 'network',
      address: printer.address,
      drawer: true,
      routes: [{ use: 'receipt' }],
    },
  })
  await api(page.request, paymentsApi.openShift, {
    body: { drawer: 'Till 1', floatFils: 20_000 },
    branchId: company.branchId,
  })
  const drawerKicks = () => printer.pages.filter((p) => readPage(p).drawer).length

  await page.goto('/pos/counter')
  await item(page, 'Latte').click()
  await page.getByRole('button', { name: 'Take payment', exact: true }).click()
  await page.getByRole('button', { name: '50.00', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Paid' })).toBeVisible()
  await expect.poll(drawerKicks).toBe(1)

  await page.getByRole('button', { name: 'Print receipt', exact: true }).click()
  await expect(page.getByText('Sent to the receipt printer', { exact: true })).toBeVisible()
  // The kitchen's ticket, the receipt and the copy, once each.
  await expect.poll(() => printer.pages.filter((p) => readPage(p).width > 0).length).toBe(3)

  // The X report on the same printer.
  await page.goto('/pos/shift')
  await page.getByRole('button', { name: 'X report', exact: true }).click()
  const pages = printer.pages.length
  await page.getByRole('button', { name: 'Print on the receipt printer' }).click()
  await expect.poll(() => printer.pages.length).toBe(pages + 1)
  await expectGoodPage(page)

  // A till that should ask first.
  await page.goto('/settings/printers')
  await page.getByLabel('Other screens').selectOption({ label: 'Ask first' })
  await expectGoodPage(page)
  await page.goto('/pos/counter')
  await item(page, 'Latte').click()
  await page.getByRole('button', { name: 'Take payment', exact: true }).click()
  await page.getByRole('button', { name: '50.00', exact: true }).click()
  await expect(page.getByText('Print the receipt?')).toBeVisible()
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'No receipt', exact: true }).click()
  await expect(page.getByText('Print the receipt?')).toBeHidden()
  await bridge.stop()
  printer.close()
})

test('a spare till carries on from one that broke, in under a minute', async ({ page, browser, baseURL }) => {
  const { company } = await venue(page)
  const dead = await tillScreen(page, browser, company.branchId)
  const [front] = await api(page.request, identityApi.listDevices, { branchId: company.branchId })
  const printer = await fakePrinter()
  const { pairingCode } = await api(page.request, identityApi.createDevice, {
    body: { name: 'Back office PC', kind: 'bridge' },
    branchId: company.branchId,
  })
  // The receipt printer and its drawer belong to the front till alone.
  await api(page.request, devicesApi.addPeripheral, {
    branchId: company.branchId,
    body: {
      kind: 'printer',
      name: 'Counter printer',
      connection: 'network',
      address: printer.address,
      drawer: true,
      routes: [{ use: 'receipt', tillIds: [front?.id ?? ''] }],
    },
  })
  const bridge = await bridgeFor(baseURL ?? '', pairingCode)
  await api(dead.request, paymentsApi.openShift, {
    body: { drawer: 'Till 1', floatFils: 20_000 },
    branchId: company.branchId,
  })

  // A table's order and a sale at the counter, neither sent, when the till dies.
  await dead.goto('/pos')
  await item(dead, 'T2').click()
  await item(dead, 'Latte').click()
  await expect(send(dead)).toBeEnabled()
  await dead.goto('/pos/counter')
  const noted = dead.waitForResponse((r) => r.url().endsWith('/api/ordering/unsent/counter'))
  await item(dead, 'Latte').click()
  await noted
  // The screen goes dark. It is switched on again further down.
  await dead.goto('about:blank')

  // From here the clock runs: a tablet out of the drawer, connected with a code, signed in and selling.
  const started = Date.now()
  const spareCode = await api(page.request, identityApi.createDevice, {
    body: { name: 'Spare till', kind: 'till' },
    branchId: company.branchId,
  })
  const context = await browser.newContext({ viewport: { width: 1024, height: 768 } })
  const spare = await context.newPage()
  await spare.goto('/device')
  await spare.getByLabel('Pairing code').fill(spareCode.pairingCode)
  await spare.getByRole('button', { name: 'Connect' }).click()
  await spare.getByRole('button', { name: 'Sara' }).click()
  await spare.keyboard.type('2468')
  await spare.keyboard.press('Enter')
  await expect(spare).toHaveURL(/\/pos\/till$/)
  await spare.getByRole('link', { name: 'Take over a broken till' }).click()
  const old = spare.getByRole('listitem', { name: 'Front till' })
  await expect(old).toContainText('2 items not sent (orders: 2)')
  await expect(old).toContainText('Comes with: Counter printer')
  await expectGoodPage(spare)
  await old.getByRole('button', { name: 'Take over' }).click()
  // The question names what is signed out, and asks for the PIN of somebody who takes money.
  const question = spare.getByRole('dialog', { name: 'Sign out Front till and take over?' })
  await expectGoodPage(spare)
  await spare.keyboard.type('1111')
  await spare.keyboard.press('Enter')
  await expect(question.getByText('Type the PIN of somebody who may take money.')).toBeVisible()
  await spare.keyboard.type('2468')
  await spare.keyboard.press('Enter')
  await expect(spare.getByRole('status').filter({ hasText: 'taken over from Front till' })).toContainText(
    'Now on this till: Counter printer',
  )
  await spare.getByRole('link', { name: 'Open the counter sale' }).click()
  await expect(spare.getByRole('region', { name: 'This sale' })).toContainText('Latte')
  await spare.getByRole('button', { name: 'Take payment', exact: true }).click()
  await spare.getByRole('button', { name: '50.00', exact: true }).click()
  await expect(spare.getByRole('heading', { name: 'Paid' })).toBeVisible()
  // The drawer of the dead till opens for the spare one, and its printer takes the receipt.
  await expect.poll(() => printer.pages.filter((p) => readPage(p).drawer).length).toBe(1)
  expect(Date.now() - started).toBeLessThan(60_000)
  test
    .info()
    .annotations.push({ type: 'spare till selling after', description: `${Date.now() - started} ms` })

  await spare.goto('/pos')
  await item(spare, 'T2').click()
  await send(spare).click()
  await expect(item(spare, 'T2')).toContainText('Ordered')

  // The broken till comes back to life: it is no longer connected and asks to be paired.
  await dead.goto('/device')
  await expect(dead.getByLabel('Pairing code')).toBeVisible()
  await dead.context().close()

  await useArabic(spare)
  await spare.goto('/pos/take-over')
  await expect(spare.getByRole('heading', { name: 'استلام جهاز متعطل' })).toBeVisible()
  await expectGoodPage(spare)
  await context.close()
  await bridge.stop()
  printer.close()
})

test('a guest takes a buzzer at the counter and it is rung when the order is ready', async ({ page }) => {
  const { company } = await venue(page)
  await api(page.request, devicesApi.addPeripheral, {
    branchId: company.branchId,
    body: { kind: 'pager', name: 'Buzzers', connection: 'test' },
  })
  await api(page.request, paymentsApi.openShift, {
    body: { drawer: 'Till 1', floatFils: 20_000 },
    branchId: company.branchId,
  })
  await page.goto('/pos/counter')
  await item(page, 'Latte').click()
  await page.getByLabel('Buzzer number').fill('12')
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Take payment', exact: true }).click()
  await page.getByRole('button', { name: '50.00', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Paid' })).toBeVisible()

  // The bar marks the drink ready, and the transmitter is told which buzzer.
  await page.goto('/pos/kitchen')
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await page.getByRole('button', { name: 'Ready', exact: true }).click()
  await expect
    .poll(async () =>
      (
        await api(page.request, devicesApi.jobs, { query: { show: 'recent' }, branchId: company.branchId })
      ).map((j) => j.title),
    )
    .toContain('Buzzers 12')
  await useArabic(page)
  await page.goto('/pos/counter')
  await expect(page.getByLabel('رقم جهاز التنبيه')).toBeVisible()
  await expectGoodPage(page)
})

test('a label with the price in it sells at that price, once the venue says which labels carry one', async ({
  page,
}) => {
  const { company, menu } = await venue(page)
  await giveBarcode(company, menu.items.steak, '42')
  await page.goto('/settings/printers')
  const prefixes = page.getByLabel('Labels with a price start with')
  await prefixes.fill('21')
  await expect(page.getByText('Two digits from 20 to 29, but not 21')).toBeVisible()
  await prefixes.fill('22')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await expectGoodPage(page)

  // 22, item 00042, AED 12.40 and a check digit, as a scanner types it.
  await page.goto('/pos')
  await item(page, 'T4').click()
  await expect(page.getByRole('heading', { name: /T4/ })).toBeVisible()
  await page.keyboard.type('2200042012407')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('complementary')).toContainText('Steak')
  await expect(page.getByRole('complementary')).toContainText('12.40')

  await useArabic(page)
  await page.goto('/settings/printers')
  await expect(page.getByLabel('ملصقات السعر تبدأ بـ')).toHaveValue('22')
  await expectGoodPage(page)
})

for (const lang of ['en', 'ar'] as const) {
  test(`a phone becomes the spare till by a manager's PIN, and stops when the till is back (${lang})`, async ({
    page,
  }) => {
    const { company } = await venue(page)
    const { branchId } = company
    await api(page.request, identityApi.createUser, {
      body: {
        name: 'Omar',
        pin: '9753',
        language: 'en',
        roles: [{ branchId, builtinRole: 'manager', roleId: null }],
      },
    })
    const { pairingCode } = await api(page.request, identityApi.createDevice, {
      body: { name: 'Front till', kind: 'till' },
      branchId,
    })
    await api(page.request, identityApi.pairDevice, { body: { code: pairingCode } })
    // The person in the office keeps their own session: only the till's cookie is put aside.
    await page.context().clearCookies({ name: 'mf_device' })

    const read = (name: string) =>
      JSON.parse(readFileSync(`apps/web/src/shared/i18n/locales/${name}/${lang}.json`, 'utf8')) as Record<
        string,
        string
      >
    const words = read('devices')
    const say = (key: string) => words[key] as string
    const type = async (pin: string) => {
      await expect(page.getByRole('dialog')).toBeVisible()
      await page.keyboard.type(pin)
      await page.keyboard.press('Enter')
    }
    if (lang === 'ar') await useArabic(page)
    await page.setViewportSize(PHONE)
    await page.goto('/pos/take-over')
    await page.getByRole('button', { name: say('spare.make') }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Front till' }).click()
    await expectGoodPage(page)
    await type('9753')
    await expect(page).toHaveURL(/\/pos\/till$/)

    await page.goto('/pos/take-over')
    await expect(page.getByText('Spare for Front till')).toBeVisible()
    await expectGoodPage(page)
    await page.getByRole('button', { name: say('spare.back') }).click()
    await type('9753')
    await expect(page).not.toHaveURL(/take-over/)
  })
}
