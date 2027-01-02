import { readFileSync } from 'node:fs'
import {
  catalogApi,
  devicesApi,
  floorApi,
  guestsApi,
  identityApi,
  inboxApi,
  orderingApi,
  paymentsApi,
  taxApi,
} from '@mubinflow/contracts'
import type { Locator, Page } from '@playwright/test'
import { bridgeFor } from './support/bridge.ts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { dropBuyerAddress, stockVenue } from './support/venue.ts'

const PHONE = { width: 390, height: 844 }

/** A restaurant with a tax number, a menu and tables. */
async function venue(page: Page) {
  const company = await signUp(page, { alcoholLicensed: true })
  await api(page.request, identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  return { company, ...(await stockVenue(company)) }
}

const menuItem = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name}`) })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function tableOrder(page: Page, branchId: string, tableId: string, menuItemIds: string[]) {
  const order = await api(page.request, orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tableId], covers: 2 },
    branchId,
  })
  // The waiter saw an ID: a mojito may be among them.
  await api(page.request, orderingApi.idCheck, {
    params: { id: order.id },
    body: { kind: 'alcohol', outcome: 'passed', document: 'emirates_id' },
    branchId,
  })
  return api(page.request, orderingApi.addLines, {
    params: { id: order.id },
    body: { lines: menuItemIds.map((menuItemId) => ({ menuItemId, qty: 1_000 })), send: true },
    branchId,
  })
}

test('a cashier opens a shift, sells a coffee for cash, prints and closes the drawer', async ({ page }) => {
  await venue(page)
  await page.goto('/pos/till')
  await expect(page.getByText('No shift is open')).toBeVisible()
  await page.getByRole('link', { name: 'Open shift' }).click()
  await page.getByLabel('Cash in the drawer to start with').fill('200')
  await button(page, 'Open shift').click()
  await expect(page.getByRole('heading', { name: /Shift 1/ })).toBeVisible()

  // Coffee, money, done: three taps after the drink.
  await page.getByRole('link', { name: 'Counter sale' }).click()
  await menuItem(page, 'Latte').click()
  await button(page, 'Take payment').click()
  await button(page, '50.00').click()
  await expect(page.getByRole('heading', { name: 'Paid' })).toBeVisible()
  await expect(page.getByText('Change')).toBeVisible()
  await expect(page.getByText('AED\u00a030.00')).toBeVisible()
  await button(page, 'Print receipt').click()
  await expect(page.getByRole('heading', { name: /Tax Invoice/ })).toBeVisible()

  await page.goto('/pos/shift')
  await button(page, 'Open drawer, no sale').click()
  const drawer = page.getByRole('dialog')
  await drawer.getByLabel('Reason').fill('Change for a guest')
  await drawer.getByRole('button', { name: 'Open drawer, no sale' }).click()
  await expect(drawer).toBeHidden()

  await button(page, 'Close shift').click()
  await page.getByLabel('How many of 200.00').fill('1')
  await button(page, 'I have counted').click()
  await expect(page.getByText('AED 20.00 short')).toBeVisible()
  await page.getByLabel('Why is it different?').fill('Counted the float only')
  await button(page, 'Close shift').click()
  await expect(page.getByRole('heading', { name: 'Shift 1 is closed' })).toBeVisible()

  await page.goto('/money/shifts')
  await expect(page.getByRole('row', { name: /Huda/ })).toContainText('short')
  await page.goto('/money/payments')
  await expect(page.getByRole('row', { name: /Cash/ })).toBeVisible()
})

test('a table pays in parts, a card in doubt is settled, and money goes back', async ({ page }) => {
  const { company, menu, tables } = await venue(page)
  await tableOrder(page, company.branchId, tables.T1, [menu.items.margherita, menu.items.mojito])
  await api(page.request, paymentsApi.openShift, {
    body: { drawer: 'Till 1', floatFils: 20_000 },
    branchId: company.branchId,
  })
  await page.goto('/pos/till')
  await button(page, 'T1')
    .or(page.getByRole('button', { name: /^T1/ }))
    .first()
    .click()

  // Half by card, and the terminal gives no answer.
  await button(page, '1 of 2').click()
  await page.getByRole('button', { name: /^Card ·/ }).click()
  await button(page, 'Not sure').click()
  await expect(page.getByText('Card payment not confirmed')).toBeVisible()
  await button(page, 'The card was charged').click()
  await page.getByRole('dialog').getByRole('button', { name: 'The card was charged' }).click()
  await expect(page.getByText('Card payment not confirmed')).toBeHidden()

  await button(page, 'Exact amount').click()
  await expect(page.getByRole('heading', { name: 'Paid' })).toBeVisible()

  await page.goto('/pos/sales')
  await page.getByRole('link', { name: 'Refund' }).click()
  await button(page, 'Everything').click()
  await page.getByLabel('Why?').fill('Wrong table')
  await button(page, 'Show what goes back').click()
  await page.getByRole('button', { name: /^Give back AED/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Done on the terminal' }).click()
  await expect(page.getByRole('heading', { name: /given back/ })).toBeVisible()
  await expect(page.getByText('Everything on this invoice was given back.')).toBeVisible()
})

test('a cashier sells a gift card into the shift and the code opens it', async ({ page }) => {
  await venue(page)
  await page.goto('/pos/shift')
  await page.getByLabel('Cash in the drawer to start with').fill('200')
  await button(page, 'Open shift').click()
  await expect(page.getByRole('heading', { name: /Shift 1/ })).toBeVisible()

  await page.goto('/pos/till')
  await page.getByRole('link', { name: 'Gift cards' }).click()
  await page.getByLabel('Amount').fill('150')
  await page.getByLabel(/Buyer's mobile, to find a lost code/).fill('0501234567')
  await page.getByRole('button', { name: /^Take AED\s150\.00$/ }).click()
  const dialog = page.getByRole('dialog')
  const code = (await dialog.getByTestId('code').innerText()).trim()
  expect(code).toMatch(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$/)
  // With no receipt printer the browser prints the screen.
  await page.evaluate(() => {
    window.print = () => document.body.setAttribute('data-printed', 'yes')
  })
  await dialog.getByRole('button', { name: 'Print receipt' }).click()
  await expect(page.locator('body')).toHaveAttribute('data-printed', 'yes')
  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('list', { name: 'Sold lately' })).toContainText(/150\.00\sleft/)

  // The buyer lost it: found by their phone and shown again. The owner needs nobody's approval.
  await page.getByLabel("Buyer's mobile number").fill('050 123 4567')
  await button(page, 'Find').click()
  await page.getByRole('list', { name: 'Lost code' }).getByRole('button', { name: 'Show the code' }).click()
  await expect(dialog.getByTestId('code')).toHaveText(code)
  await expect(dialog.getByRole('button', { name: 'Copy the code' })).toBeVisible()
})

test('a pass is sold and used on a bill at the till', async ({ page }) => {
  await venue(page)
  await page.goto('/pos/shift')
  await page.getByLabel('Cash in the drawer to start with').fill('200')
  await button(page, 'Open shift').click()
  await expect(page.getByRole('heading', { name: /Shift 1/ })).toBeVisible()

  await page.goto('/pos/gift-cards')
  await page.getByLabel('What is sold').selectOption('pass')
  await page.getByLabel('Price').fill('60')
  await page.getByLabel('Number of uses').fill('5')
  await page.getByRole('checkbox', { name: 'Latte' }).check()
  await page.getByRole('button', { name: /^Take AED\s60\.00$/ }).click()
  const dialog = page.getByRole('dialog')
  const code = (await dialog.getByTestId('code').innerText()).trim()
  await dialog.getByRole('button', { name: 'Done' }).click()

  await page.goto('/pos/counter')
  await menuItem(page, 'Latte').click()
  await button(page, 'Take payment').click()
  await button(page, 'Prepaid pass').click()
  await dialog.getByLabel('Pass code').fill(code)
  await dialog.getByRole('button', { name: 'Use this pass' }).click()
  await expect(page.getByRole('heading', { name: 'Paid' })).toBeVisible()
})

for (const lang of ['en', 'ar'] as const) {
  test(`a guest buys a gift card for a friend on a phone (${lang})`, async ({ page, browser }) => {
    const { company } = await venue(page)
    const branchId = company.branchId
    await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' } })
    await api(page.request, inboxApi.saveAccount, {
      params: { branchId },
      body: { channel: 'sms', provider: 'test', senderId: 'PALM' },
    })
    await page.goto('/money/till')
    await page.getByRole('switch', { name: 'Guests can buy gift cards for a friend online' }).click()
    await expect(page.getByRole('link', { name: /gift-card/ })).toBeVisible()

    const guest = await browser.newContext({ viewport: PHONE })
    const phone = await guest.newPage()
    if (lang === 'ar') await useArabic(phone)
    const t =
      lang === 'en'
        ? {
            title: 'Send a gift card',
            friend: 'Their name',
            friendPhone: 'Their mobile number',
            you: 'Your name',
            yourPhone: 'Your mobile number',
            pay: 'Pay and send',
            sent: 'Your gift card is on its way',
            wallet: 'Add to Apple Wallet',
          }
        : {
            title: 'إرسال بطاقة هدية',
            friend: 'اسمه',
            friendPhone: 'رقم هاتفه المتحرك',
            you: 'اسمك',
            yourPhone: 'رقم هاتفك المتحرك',
            pay: 'الدفع والإرسال',
            sent: 'بطاقة هديتك في الطريق',
            wallet: 'أضف إلى Apple Wallet',
          }
    await phone.goto(`/gift-card/${branchId}`)
    await expect(phone.getByRole('heading', { name: t.title })).toBeVisible()
    await phone.getByLabel(t.friend, { exact: true }).fill('Omar')
    await phone.getByLabel(t.friendPhone).fill('0505111333')
    await phone.getByLabel(t.you, { exact: true }).fill('Sara')
    await phone.getByLabel(t.yourPhone).fill('0501111222')
    await expectGoodPage(phone)
    await phone.getByRole('button', { name: t.pay }).click()
    await phone.locator('button[value="pay"]').click()
    await expect(phone.getByRole('heading', { name: t.sent })).toBeVisible()
    await expect(phone.getByText(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$/)).toBeVisible()
    await expect(phone.getByRole('button', { name: t.wallet })).toBeVisible()
    await expectGoodPage(phone)
    await guest.close()
  })
}

for (const lang of ['en', 'ar'] as const) {
  test(`money credited in the back office is listed and given back (${lang})`, async ({ page }) => {
    const { company, menu, tables } = await venue(page)
    const branchId = company.branchId
    const order = await tableOrder(page, branchId, tables.T2, [menu.items.margherita])
    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 20_000 },
      branchId,
    })
    const check = order.checks[0]
    const paid = await api(page.request, paymentsApi.pay, {
      params: { id: check?.id ?? '' },
      body: { paymentId: crypto.randomUUID(), method: 'cash', amountFils: check?.totals.totalFils ?? 0 },
      branchId,
    })
    await api(page.request, paymentsApi.creditInvoice, {
      params: { id: paid.invoiceId ?? '' },
      body: { refundId: crypto.randomUUID(), reason: 'Cold food', lines: null },
      branchId,
    })
    if (lang === 'ar') await useArabic(page)
    await page.setViewportSize(PHONE)
    const [title, give] = lang === 'en' ? ['To give back', 'Give back'] : ['مبالغ يجب ردها', 'رد المبلغ']
    await page.goto('/money/payments')
    const list = page.getByRole('list', { name: title })
    await expect(list.getByRole('listitem')).toHaveCount(1)
    await expectGoodPage(page)
    await list.getByRole('button', { name: give }).click()
    await expect(list).toHaveCount(0)
  })
}

test('a drawer somebody else has open is not offered, and the day report names it', async ({ page }) => {
  const { company } = await venue(page)
  const branchId = company.branchId
  await api(page.request, paymentsApi.openShift, {
    body: { drawer: 'Pool bar', floatFils: 20_000 },
    branchId,
  })
  await page.goto('/money/shifts')
  await page.getByRole('button', { name: 'Day report' }).click()
  await expect(page.getByText(/Pool bar is still open since/)).toBeVisible()
})

for (const lang of ['en', 'ar'] as const) {
  test(`till screens are accessible and fit a phone (${lang})`, async ({ page }) => {
    const { company, menu, tables } = await venue(page)
    const branchId = company.branchId
    const full = await tableOrder(page, branchId, tables.T2, [menu.items.margherita])
    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 20_000 },
      branchId,
    })
    await api(page.request, paymentsApi.takeDeposit, {
      body: {
        paymentId: crypto.randomUUID(),
        method: 'cash',
        amountFils: 10_000,
        detail: 'Mariam, Saturday',
      },
      branchId,
    })
    const check = full.checks[0]?.id ?? ''
    await api(page.request, paymentsApi.startCard, {
      params: { id: check },
      body: { paymentId: crypto.randomUUID(), amountFils: 1_000 },
      branchId,
    })
    if (lang === 'ar') await useArabic(page)
    await page.setViewportSize(PHONE)
    const paths = [
      '/pos/till',
      '/pos/counter',
      `/pos/pay/${check}`,
      '/pos/shift',
      '/pos/doubts',
      '/pos/sales',
      '/pos/deposits',
      '/pos/gift-cards',
      '/money/payments',
      '/money/shifts',
      '/money/payouts',
      '/money/till',
    ]
    for (const path of paths) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await expect(page.getByRole('status').filter({ has: page.locator('.animate-spin') })).toHaveCount(0)
      await expectGoodPage(page)
      // The page itself does not scroll sideways when a pane inside it is too wide, so the button is looked at.
      if (path === '/pos/counter') {
        const takeMoney = page.getByRole('button', { name: /^(Take payment|استلام الدفع)$/ })
        await expect(takeMoney).toBeInViewport({ ratio: 1 })
      }
    }
  })
}

const COMPANY = { name: 'Gulf Events LLC', trn: '100000000000003' }
const WORDS = {
  en: {
    needed: 'Company address needed',
    address: 'Company address',
    save: 'Save',
    card: /^Card ·/,
    exact: 'Exact amount',
    stuck: 'Money received, on no bill',
    apply: 'Put it on the bill',
    none: 'Nothing to decide',
  },
  ar: {
    needed: 'يلزم عنوان الشركة',
    address: 'عنوان الشركة',
    save: 'حفظ',
    card: /^بطاقة ·/,
    exact: 'المبلغ بالضبط',
    stuck: 'مبلغ مستلم دون حساب',
    apply: 'أضِفه إلى الحساب',
    none: 'لا شيء يحتاج إلى قرار',
  },
}

for (const lang of ['en', 'ar'] as const) {
  test(`a company bill over AED 10,000 asks for the address before any money (${lang})`, async ({ page }) => {
    const words = WORDS[lang]
    const { company, menu, tables } = await venue(page)
    const { branchId } = company
    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 20_000 },
      branchId,
    })
    const order = await tableOrder(page, branchId, tables.T1, [menu.items.margherita])
    const checkId = order.checks[0]?.id ?? ''
    await api(page.request, orderingApi.setBuyer, {
      params: { id: checkId },
      body: { buyer: COMPANY },
      branchId,
    })
    await api(page.request, orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: menu.items.margherita, qty: 250_000 }], send: true },
      branchId,
    })

    if (lang === 'ar') await useArabic(page)
    await page.goto(`/pos/pay/${checkId}`)
    await expect(page.getByRole('heading', { name: words.needed })).toBeVisible()
    await expect(page.getByRole('button', { name: words.card })).toBeHidden()
    await expect(page.getByRole('button', { name: words.exact, exact: true })).toBeHidden()
    await expectGoodPage(page)
    await page.getByRole('textbox', { name: words.address }).fill('Office 12, Al Quoz 3, Dubai')
    await button(page, words.save).click()
    await expect(page.getByRole('button', { name: words.card })).toBeVisible()

    // A bill an older version let through: the card is charged and the money is on no bill.
    const view = await api(page.request, paymentsApi.check, { params: { id: checkId }, branchId })
    const paymentId = crypto.randomUUID()
    await api(page.request, paymentsApi.startCard, {
      params: { id: checkId },
      body: { paymentId, amountFils: view.freeFils },
      branchId,
    })
    await dropBuyerAddress(company, checkId, COMPANY)
    await api(page.request, paymentsApi.cardResult, {
      params: { id: paymentId },
      body: { result: 'approved' },
      branchId,
    })

    await page.goto('/pos/doubts')
    await expect(page.getByText(words.stuck)).toBeVisible()
    await expect(button(page, words.apply)).toBeHidden()
    await expectGoodPage(page)
    await page.getByRole('textbox', { name: words.address }).fill('Office 12, Al Quoz 3, Dubai')
    await button(page, words.save).click()
    await button(page, words.apply).click()
    await page.getByRole('dialog').getByRole('button', { name: words.apply }).click()
    await expect(page.getByText(words.none)).toBeVisible()
  })
}

for (const lang of ['en', 'ar'] as const) {
  test(`a bill with nothing to pay is closed from the pay screen (${lang})`, async ({ page }) => {
    const { company, menu, tables } = await venue(page)
    const { branchId } = company
    const order = await tableOrder(page, branchId, tables.T1, [menu.items.latte])
    const checkId = order.checks[0]?.id ?? ''
    await api(page.request, orderingApi.addDiscount, {
      params: { id: order.id },
      body: { kind: 'free', value: 0, reason: 'Loyal guest' },
      branchId,
    })

    if (lang === 'ar') await useArabic(page)
    await page.goto(`/pos/pay/${checkId}`)
    const close = lang === 'en' ? 'Close, nothing to pay' : 'إغلاق، لا مبلغ للدفع'
    await expect(button(page, close)).toBeVisible()
    await expectGoodPage(page)
    await button(page, close).click()
    await expect(page.getByRole('heading', { name: lang === 'en' ? 'Paid' : 'تم الدفع' })).toBeVisible()
  })
}

for (const lang of ['en', 'ar'] as const) {
  test(`the counter and the pay screen say what is in each drink (${lang})`, async ({ page }) => {
    const { company } = await venue(page)
    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 20_000 },
      branchId: company.branchId,
    })
    if (lang === 'ar') await useArabic(page)
    const latte = lang === 'en' ? 'Latte' : 'لاتيه'
    await page.goto('/pos/counter')
    const basket = page.getByRole('region', { name: lang === 'en' ? 'This sale' : 'هذا البيع' })
    await menuItem(page, latte).click()
    await expect(basket.getByText('Full fat')).toBeVisible()
    await basket.getByRole('button', { name: new RegExp(`^${latte}`) }).click()
    await page.getByRole('dialog').getByRole('button', { name: /^Oat/ }).click()
    await button(page, lang === 'en' ? 'Save' : 'حفظ').click()
    await expect(basket.getByText('Oat')).toBeVisible()
    await expectGoodPage(page)

    await button(page, lang === 'en' ? 'Take payment' : 'استلام الدفع').click()
    const items = page.getByRole('list', { name: lang === 'en' ? 'Items' : 'الأصناف' })
    await expect(items).toContainText(latte)
    await expect(items).toContainText('Oat')
    await expectGoodPage(page)
  })
}

for (const lang of ['en', 'ar'] as const) {
  test(`counted dishes show what is left and a refusal names the dish (${lang})`, async ({ page }) => {
    const { company, menu } = await venue(page)
    const { branchId } = company
    if (lang === 'ar') await useArabic(page)
    const words =
      lang === 'en'
        ? { dish: 'Latte', left: '3 left', one: '1 left', pay: 'Take payment', refused: 'Latte: only 1 left' }
        : {
            dish: 'لاتيه',
            left: 'متبقٍ 3',
            one: 'متبقٍ 1',
            pay: 'استلام الدفع',
            refused: 'لاتيه: لم يبقَ منه إلا 1',
          }
    await page.goto('/pos/counter')
    const tile = menuItem(page, words.dish).first()
    await expect(tile).toBeVisible()
    // The kitchen starts counting while the till is open.
    await api(page.request, catalogApi.setAvailability, {
      body: { itemId: menu.items.latte, action: 'count', remaining: 3, for: 'today' },
      branchId,
    })
    await expect(tile).toContainText(words.left)
    await tile.click()
    await tile.click()
    await expect(tile).toContainText(words.one)

    // Another till sells two first.
    const other = await api(page.request, orderingApi.openOrder, { body: { channel: 'counter' }, branchId })
    await api(page.request, orderingApi.addLines, {
      params: { id: other.id },
      body: { lines: [{ menuItemId: menu.items.latte, qty: 2_000 }], send: true },
      branchId,
    })
    await button(page, words.pay).click()
    const refusal = page.getByRole('alert').filter({ hasText: words.refused })
    await expect(refusal).toBeVisible()
    const [said, pay] = [await refusal.boundingBox(), await button(page, words.pay).boundingBox()]
    expect(said && pay && said.y + said.height <= pay.y).toBe(true)
    await expectGoodPage(page)

    // The same words on a table's order, above its Send button.
    const table = await api(page.request, orderingApi.openOrder, { body: { channel: 'counter' }, branchId })
    await page.goto(`/pos/order/${table.id}`)
    await tile.click()
    await api(page.request, orderingApi.addLines, {
      params: { id: other.id },
      body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
      branchId,
    })
    await page.getByRole('button', { name: lang === 'en' ? 'Send' : 'إرسال', exact: true }).click()
    await expect(
      page.getByRole('alert').filter({ hasText: lang === 'en' ? 'Latte has run out' : 'نفد: لاتيه' }),
    ).toBeVisible()
  })
}

for (const lang of ['en', 'ar'] as const) {
  test(`closing a receipt goes back to the till (${lang})`, async ({ page }) => {
    const { company, menu, tables } = await venue(page)
    const { branchId } = company
    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 20_000 },
      branchId,
    })
    const order = await tableOrder(page, branchId, tables.T1, [menu.items.latte])
    const checkId = order.checks[0]?.id ?? ''
    if (lang === 'ar') await useArabic(page)
    const words =
      lang === 'en'
        ? { note: /50\.00/, paid: 'Paid', print: 'Print receipt', close: 'Close', change: 'Change' }
        : { note: /50\.00/, paid: 'تم الدفع', print: 'طباعة الإيصال', close: 'إغلاق', change: 'الباقي للضيف' }
    await page.goto(`/pos/pay/${checkId}`)
    // A note larger than the bill: there is change to hand over.
    await page.getByRole('button', { name: words.note }).first().click()
    await expect(page.getByText(words.change)).toBeVisible()
    await button(page, words.print).click()
    await expect(page).toHaveURL(/\/print\/receipt\//)
    const receipt = page.url()
    await button(page, words.close).click()
    await expect(page).toHaveURL(new RegExp(`/pos/pay/${checkId}$`))
    await expect(page.getByRole('heading', { name: words.paid })).toBeVisible()
    // The guest may still be waiting for it.
    await expect(page.getByText(words.change)).toBeVisible()

    // Opened on its own, as after a reload on a screen with no Back button.
    await page.goto(receipt)
    await button(page, words.close).click()
    await expect(page).toHaveURL(/\/pos\/till$/)
  })
}

for (const lang of ['en', 'ar'] as const) {
  test(`a closed bill is opened again, corrected and closed with a new invoice (${lang})`, async ({
    page,
  }) => {
    const { company, menu, tables } = await venue(page)
    const { branchId } = company
    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 20_000 },
      branchId,
    })
    const order = await tableOrder(page, branchId, tables.T1, [menu.items.margherita])
    const checkId = order.checks[0]?.id ?? ''
    const first = await api(page.request, paymentsApi.pay, {
      params: { id: checkId },
      body: { paymentId: crypto.randomUUID(), method: 'cash', amountFils: 4_500 },
      branchId,
    })
    const words =
      lang === 'en'
        ? {
            latte: 'Latte',
            open: 'Open the bill again',
            why: 'Why is it being opened again?',
            confirm: 'Open the bill',
            banner: 'This bill was opened again.',
            send: 'Send',
            pay: 'Take payment',
            exact: 'Exact amount',
            paid: 'Paid',
            back: /^Give back/,
          }
        : {
            latte: 'لاتيه',
            open: 'إعادة فتح الحساب',
            why: 'لماذا يُعاد فتحها؟',
            confirm: 'فتح الحساب',
            banner: 'أُعيد فتح هذا الحساب.',
            send: 'إرسال',
            pay: 'استلام الدفع',
            exact: 'المبلغ بالضبط',
            paid: 'تم الدفع',
            back: /^أعِد/,
          }
    if (lang === 'ar') await useArabic(page)

    await page.goto(`/pos/refund/${first.invoiceId}`)
    await button(page, words.open).click()
    await expectGoodPage(page)
    await page.getByRole('dialog').getByRole('textbox', { name: words.why }).fill('A coffee was forgotten')
    await page.getByRole('dialog').getByRole('button', { name: words.confirm, exact: true }).click()
    await expect(page.getByRole('status').filter({ hasText: words.banner })).toBeVisible()
    await expectGoodPage(page)

    await page.getByRole('searchbox').fill(words.latte)
    await menuItem(page, words.latte).click()
    await button(page, words.send).click()
    await page.getByRole('link', { name: words.pay, exact: true }).click()
    await expect(page.getByTestId('open')).toContainText('20.00')
    await button(page, words.exact).click()
    await expect(page.getByRole('heading', { name: words.paid })).toBeVisible()

    // Opened once more, the coffee taken off: the money goes back out of the drawer.
    const { items } = await api(page.request, paymentsApi.sales, { branchId })
    await api(page.request, paymentsApi.reopen, {
      params: { id: items[0]?.invoiceId ?? '' },
      body: { reason: 'The coffee was for another table' },
      branchId,
    })
    const again = await api(page.request, orderingApi.order, { params: { id: order.id }, branchId })
    const latte = again.lines.find((l) => l.menuItemId === menu.items.latte)
    await api(page.request, orderingApi.cancelLine, {
      params: { id: latte?.id ?? '' },
      body: { reason: 'Wrong table', made: false },
      branchId,
    })
    await page.goto(`/pos/pay/${checkId}`)
    await expect(page.getByRole('button', { name: words.back })).toBeVisible()
    await expectGoodPage(page)
    await page.getByRole('button', { name: words.back }).click()
    await expect(page.getByRole('heading', { name: words.paid })).toBeVisible()
  })
}

for (const lang of ['en', 'ar'] as const) {
  test(`the owner sets a suggestion and the till offers it in one tap (${lang})`, async ({ page }) => {
    const { company } = await venue(page)
    if (lang === 'ar') await useArabic(page)
    const words =
      lang === 'en'
        ? {
            latte: 'Latte',
            pizza: 'Margherita',
            add: 'Add a suggestion',
            when: 'When this is ordered',
            save: 'Save',
            offer: 'With that?',
          }
        : {
            latte: 'لاتيه',
            pizza: 'مارغريتا',
            add: 'إضافة اقتراح',
            when: 'عند طلب',
            save: 'حفظ',
            offer: 'مع ذلك؟',
          }
    await page.goto('/menu/suggestions')
    await expectGoodPage(page)
    await page.getByRole('button', { name: words.add }).first().click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('combobox', { name: words.when }).selectOption({ label: words.latte })
    await dialog.getByRole('button', { name: words.pizza, exact: true }).click()
    await expectGoodPage(page)
    await dialog.getByRole('button', { name: words.save, exact: true }).click()
    await expect(dialog).toBeHidden()

    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 20_000 },
      branchId: company.branchId,
    })
    await page.goto('/pos/counter')
    await expect(page.getByRole('group', { name: words.offer })).toBeHidden()
    await menuItem(page, words.latte).first().click()
    const offer = page.getByRole('group', { name: words.offer })
    await offer.getByRole('button', { name: new RegExp(words.pizza) }).click()
    // On the sale now, so it is not offered again.
    await expect(offer).toBeHidden()
    await expect(
      page.getByRole('region', { name: /./ }).filter({ hasText: words.pizza }).first(),
    ).toBeVisible()
    await expectGoodPage(page)
  })
}

for (const lang of ['en', 'ar'] as const) {
  test(`dollars are taken at the owner's rate and counted apart (${lang})`, async ({ page }) => {
    const { company, menu, tables } = await venue(page)
    const { branchId } = company
    const words =
      lang === 'en'
        ? {
            add: 'Add a currency',
            rate: 'Dirhams for 1 US dollar',
            save: 'Save',
            saved: 'Saved',
            open: 'Foreign cash',
            received: 'Amount handed over',
            take: /^Take AED/,
            paid: 'Paid',
            close: 'Close shift',
            many: 'How many of',
            coins: 'Other coins, as an amount',
            dollars: 'US dollar notes in the drawer',
            counted: 'I have counted',
            closed: 'Shift 1 is closed',
          }
        : {
            add: 'إضافة عملة',
            rate: 'كم درهمًا يساوي 1 دولار أمريكي',
            save: 'حفظ',
            saved: 'تم الحفظ',
            open: 'نقد أجنبي',
            received: 'المبلغ المستلم',
            take: /^استلم/,
            paid: 'تم الدفع',
            close: 'إغلاق الوردية',
            many: 'عدد فئة',
            coins: 'قطع أخرى (كمبلغ)',
            dollars: 'أوراق دولار أمريكي في الدرج',
            counted: 'انتهيت من العد',
            closed: 'أُغلقت الوردية 1',
          }
    if (lang === 'ar') await useArabic(page)

    await page.goto('/money/till')
    await page.getByRole('combobox', { name: words.add }).selectOption('USD')
    await page.getByRole('textbox', { name: words.rate }).fill('3.6725')
    await expectGoodPage(page)
    await button(page, words.save).first().click()
    await expect(page.getByText(words.saved).first()).toBeVisible()

    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 20_000 },
      branchId,
    })
    const order = await tableOrder(page, branchId, tables.T1, [menu.items.margherita])
    await page.goto(`/pos/pay/${order.checks[0]?.id}`)
    await button(page, words.open).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox', { name: words.received }).fill('20')
    await expect(dialog.getByRole('status')).toContainText('28.25')
    await expectGoodPage(page)
    await dialog.getByRole('button', { name: words.take }).click()
    await expect(page.getByRole('heading', { name: words.paid })).toBeVisible()

    await page.goto('/pos/shift')
    await page.getByRole('button', { name: words.close, exact: true }).click()
    // 200.00 less 28.25 of change: 171.75 in dirhams, and the twenty dollars beside them.
    for (const note of ['100.00', '50.00', '20.00']) {
      await page.getByRole('textbox', { name: `${words.many} ${note}`, exact: true }).fill('1')
    }
    await page.getByRole('textbox', { name: words.coins }).fill('1.75')
    await page.getByRole('textbox', { name: words.dollars }).fill('20')
    await expectGoodPage(page)
    await button(page, words.counted).click()
    await button(page, words.close).click()
    await expect(page.getByRole('heading', { name: words.closed })).toBeVisible()
    const shifts = await api(page.request, paymentsApi.shifts, {
      query: { from: '2000-01-01', to: '2100-01-01' },
      branchId,
    })
    expect(shifts[0]?.countedCashFils).toBe(shifts[0]?.expectedCashFils)
  })
}

for (const lang of ['en', 'ar'] as const) {
  test(`a chargeback is logged with its evidence and its outcome (${lang})`, async ({ page }) => {
    const { company, menu, tables } = await venue(page)
    const { branchId } = company
    const order = await tableOrder(page, branchId, tables.T1, [menu.items.margherita])
    const checkId = order.checks[0]?.id ?? ''
    const paymentId = crypto.randomUUID()
    await api(page.request, paymentsApi.startCard, {
      params: { id: checkId },
      body: { paymentId, amountFils: 4_500 },
      branchId,
    })
    await api(page.request, paymentsApi.cardResult, {
      params: { id: paymentId },
      body: { result: 'approved', detail: 'SLIP-7781' },
      branchId,
    })
    const words =
      lang === 'en'
        ? {
            add: 'Record a chargeback',
            which: 'Which payment?',
            reason: 'Reason the company gives',
            save: 'Save',
            slip: 'Terminal slip or reference',
            attach: /Add a photo or PDF/,
            file: 'File 1',
            lost: 'We lost',
            state: 'Lost',
            print: 'Print the evidence',
          }
        : {
            add: 'تسجيل اعتراض',
            which: 'أي دفعة؟',
            reason: 'السبب الذي تذكره الشركة',
            save: 'حفظ',
            slip: 'إيصال الجهاز أو المرجع',
            attach: /أضف صورة/,
            file: 'الملف 1',
            lost: 'خسرنا',
            state: 'خُسر',
            print: 'طباعة الأدلة',
          }
    if (lang === 'ar') await useArabic(page)
    await page.goto('/money/chargebacks')
    await expectGoodPage(page)
    await page.getByRole('button', { name: words.add }).first().click()
    const dialog = page.getByRole('dialog')
    const which = dialog.getByRole('combobox', { name: words.which })
    await expect(which.locator('option')).toHaveCount(2)
    await which.selectOption({ index: 1 })
    await dialog.getByRole('textbox', { name: words.reason }).fill('Guest says they never visited')
    await expectGoodPage(page)
    await dialog.getByRole('button', { name: words.save, exact: true }).click()

    // The evidence is there without anybody gathering it.
    await expect(page.getByText('SLIP-7781')).toBeVisible()
    await expect(page.getByText('Margherita').or(page.getByText('مارغريتا')).first()).toBeVisible()
    await page.locator('input[type="file"]').setInputFiles({
      name: 'slip.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4 signed slip'),
    })
    await expect(page.getByRole('link', { name: words.file }).first()).toBeVisible()
    await button(page, words.save).click()
    await expectGoodPage(page)
    await button(page, words.lost).click()
    await page.getByRole('dialog').getByRole('button', { name: words.lost }).click()
    await expect(page.getByText(`· ${words.state}`)).toBeVisible()

    await page.getByRole('link', { name: words.print }).click()
    await expect(page).toHaveURL(/\/print\/chargeback\//)
    await expect(page.getByText('SLIP-7781')).toBeVisible()
    await expectGoodPage(page)
  })
}

for (const lang of ['en', 'ar'] as const) {
  test(`cash taken to the bank waits for its slip until it is confirmed (${lang})`, async ({ page }) => {
    const { branchId } = (await venue(page)).company
    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 20_000 },
      branchId,
    })
    await api(page.request, paymentsApi.drawer, {
      body: { kind: 'bank_deposit', amountFils: 5_000, reason: 'Night safe' },
      branchId,
    })
    const ar = lang === 'ar'
    if (ar) await useArabic(page)
    await page.goto('/money/shifts')
    await expect(page.getByText(ar ? 'بانتظار القسيمة' : 'Waiting for the slip')).toBeVisible()
    await button(page, ar ? 'تأكيد بالقسيمة' : 'Confirm with the slip').click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel(ar ? 'رقم قسيمة البنك' : 'Number on the bank slip').fill('SL-204')
    await dialog.getByRole('button', { name: ar ? 'تأكيد بالقسيمة' : 'Confirm with the slip' }).click()
    await expect(page.getByText(ar ? 'وصل إلى البنك' : 'At the bank')).toBeVisible()
    await expectGoodPage(page)
  })

  test(`every bill adds up where service charge and fee come on top (${lang})`, async ({ page, browser }) => {
    const { company, menu, tables } = await venue(page)
    const { branchId } = company
    const { today } = await api(page.request, taxApi.feeSettings, { branchId })
    await api(page.request, taxApi.saveFeeSettings, {
      body: {
        validFrom: today,
        serviceChargeBp: 1_000,
        serviceChargeChannels: ['waiter', 'table_qr'],
        municipalityFeeBp: 700,
        feeOnServiceCharge: true,
        vatOnFee: true,
        priceBasis: 'vat_inclusive',
        acceptServiceChargeWarning: true,
      },
      branchId,
    })
    const cards = await api(page.request, floorApi.qrCards, { branchId })
    const order = await tableOrder(page, branchId, tables.T1, [menu.items.margherita, menu.items.latte])
    const check = order.checks[0]
    const words =
      lang === 'en'
        ? { bill: 'Bill', service: 'Service charge', fee: 'Municipality fee', vat: 'VAT added' }
        : {
            bill: 'الحساب',
            service: 'رسوم الخدمة',
            fee: 'رسوم البلدية',
            vat: 'ضريبة القيمة المضافة على ما سبق',
          }
    if (lang === 'ar') await useArabic(page)

    /** The prices and the rows added under them, read off the screen, come to the total beside them. */
    const addsUp = async (scope: Locator) => {
      await expect(scope.getByText(words.vat, { exact: true })).toBeVisible()
      await expect(scope.getByText(words.service, { exact: true })).toBeVisible()
      await expect(scope.getByText(words.fee, { exact: true })).toBeVisible()
      const text = (await scope.innerText()).replace(/,/g, '')
      for (const fils of [
        ...(check?.lines.map((l) => l.amountFils) ?? []),
        check?.totals.serviceChargeFils,
        check?.totals.municipalityFeeFils,
        check?.totals.totalFils,
      ]) {
        expect(text).toContain(((fils ?? 0) / 100).toFixed(2))
      }
    }
    const lines = check?.lines.reduce((sum, l) => sum + l.amountFils, 0) ?? 0
    const onTop = (check?.totals.totalFils ?? 0) - lines
    const vatAdded = onTop - (check?.totals.serviceChargeFils ?? 0) - (check?.totals.municipalityFeeFils ?? 0)
    expect(vatAdded).toBeGreaterThan(0)
    const vatText = (vatAdded / 100).toFixed(2)

    await page.goto(`/pos/order/${order.id}`)
    await button(page, words.bill).click()
    const dialog = page.getByRole('dialog')
    await addsUp(dialog)
    await expect(dialog).toContainText(vatText)
    await expectGoodPage(page)

    await page.goto(`/pos/pay/${check?.id}`)
    await addsUp(page.locator('main, body').first())
    await expectGoodPage(page)

    await api(page.request, orderingApi.printBill, { params: { id: check?.id ?? '' }, branchId })
    await page.goto(`/print/bill/${check?.id}`)
    await addsUp(page.locator('article'))
    await expectGoodPage(page)

    const guest = await (await browser.newContext({ locale: lang === 'ar' ? 'ar-AE' : 'en-AE' })).newPage()
    await guest.setViewportSize({ width: 390, height: 844 })
    await guest.goto(new URL(cards.find((c) => c.tableId === tables.T1)?.url ?? '').pathname)
    await guest.getByRole('button', { name: lang === 'en' ? 'Your table' : 'طاولتك' }).click()
    await addsUp(guest.locator('body'))
    await expectGoodPage(guest)
  })
}

for (const lang of ['en', 'ar'] as const) {
  test(`a coffee that has been earned is seen at the counter and at the top of payment (${lang})`, async ({
    page,
  }) => {
    const { menu } = await venue(page)
    const rewardId = crypto.randomUUID()
    await api(page.request, guestsApi.saveReward, {
      params: { id: rewardId },
      body: {
        name: 'Coffee card',
        nameAr: 'بطاقة القهوة',
        paysWith: 'stamps',
        cost: 9,
        gives: 'item',
        menuItemIds: [menu.items.latte],
      },
    })
    await api(page.request, guestsApi.saveLoyaltySettings, {
      body: { pointsPerAed: 0, pointValueFils: 0, expiryMonths: 0, birthdayPoints: 0, tiers: [] },
    })
    const guest = await api(page.request, guestsApi.create, {
      body: { name: 'Maha', phones: ['0507654321'] },
    })
    await api(page.request, guestsApi.adjustLoyalty, {
      params: { id: guest.id },
      body: { rewardId, amount: 9, reason: 'Brought over from the paper card' },
    })
    const words =
      lang === 'en'
        ? {
            latte: /^Latte/,
            find: 'Find guest',
            search: 'Phone, name or regular number',
            ready: 'Coffee card: free now',
            pay: 'Take payment',
            reward: 'Coffee card',
            points: /Points/,
          }
        : {
            latte: /^لاتيه/,
            find: 'البحث عن ضيف',
            search: 'الهاتف أو الاسم أو رقم الضيف الدائم',
            ready: 'بطاقة القهوة: مجانًا الآن',
            pay: 'استلام الدفع',
            reward: 'بطاقة القهوة',
            points: /النقاط|نقاط/,
          }
    if (lang === 'ar') await useArabic(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/pos/counter')
    await page.getByRole('button', { name: words.latte }).first().click()
    await button(page, words.find).click()
    await page.getByRole('dialog').getByLabel(words.search).fill('0507654321')
    await page.getByRole('dialog').getByRole('button', { name: /Maha/ }).click()
    await expect(page.getByText(words.ready)).toBeInViewport()
    await expectGoodPage(page)

    await button(page, words.pay).click()
    const reward = button(page, words.reward)
    // On the screen without scrolling, and not a word about points, which this house does not give.
    await expect(reward).toBeInViewport()
    await expect(page.getByText(words.points)).toHaveCount(0)
    await expectGoodPage(page)
    await reward.click()
    await expect(page.getByTestId('open')).toContainText('0.00')
  })
}

for (const lang of ['en', 'ar'] as const) {
  test(`the closing papers after midnight show the day that is closing (${lang})`, async ({ page }) => {
    const { company, menu, tables } = await venue(page)
    const { branchId } = company
    const opened = await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 20_000 },
      branchId,
    })
    await api(page.request, paymentsApi.sellValue, {
      body: {
        paymentId: crypto.randomUUID(),
        kind: 'pass',
        amountFils: 15_000,
        uses: 10,
        menuItemIds: [menu.items.latte],
        method: 'cash',
      },
      branchId,
    })
    const order = await tableOrder(page, branchId, tables.T1, [menu.items.margherita])
    await api(page.request, paymentsApi.pay, {
      params: { id: order.checks[0]?.id ?? '' },
      body: { paymentId: crypto.randomUUID(), method: 'cash', amountFils: 4_500 },
      branchId,
    })
    // Five dirhams short, and most of it to the safe.
    await api(page.request, paymentsApi.countShift, {
      params: { id: opened.id },
      body: { notes: [{ fils: 100, count: 390 }] },
      branchId,
    })
    await api(page.request, paymentsApi.closeShift, {
      params: { id: opened.id },
      body: { toSafeFils: 15_000, reason: 'Gave wrong change' },
      branchId,
    })
    const words =
      lang === 'en'
        ? {
            day: 'Day report',
            float: 'Started with',
            atClosing: 'Moved to the safe at closing',
            difference: 'Difference',
            stillOpen: 'Of which in drawers not closed yet',
            pass: 'Prepaid pass sold',
          }
        : {
            day: 'تقرير اليوم',
            float: 'رصيد البداية',
            atClosing: 'نُقل إلى الخزنة عند الإغلاق',
            difference: 'الفرق',
            stillOpen: 'منها في أدراج لم تُغلق بعد',
            pass: 'بيع اشتراك مدفوع مسبقًا',
          }
    if (lang === 'ar') await useArabic(page)
    // Half past three in the morning, after the trading day the sales belong to.
    const next = new Date(Date.parse(`${opened.businessDay}T00:00:00Z`) + 86_400_000).toISOString()
    await page.clock.setFixedTime(new Date(`${next.slice(0, 10)}T03:30:00+04:00`))

    await page.goto('/money/shifts')
    await button(page, words.day).click()
    const report = page.getByRole('dialog')
    await expect(report.getByText(words.atClosing)).toBeVisible()
    await expect(report.getByText(words.difference, { exact: true }).first()).toBeVisible()
    await expect(report).toContainText('150.00')
    await expect(report).toContainText('Gave wrong change')
    await expect(report.getByText(words.float).first()).toBeVisible()
    // Nothing in English is left beside an Arabic line.
    if (lang === 'ar') await expect(report).not.toContainText('Opening float')
    await expectGoodPage(page)

    await page.goto('/money/payments')
    await expect(page.getByRole('cell', { name: words.pass })).toBeVisible()
    await expectGoodPage(page)

    // With a drawer open, the report says how much of what it expects nobody has counted yet.
    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 24_000 },
      branchId,
    })
    await page.goto('/money/shifts')
    await button(page, words.day).click()
    await expect(page.getByRole('dialog').getByText(words.stillOpen)).toBeVisible()
    await expect(page.getByRole('dialog')).toContainText('240.00')
    await expectGoodPage(page)
  })
}

for (const lang of ['en', 'ar'] as const) {
  test(`a tip written on the card slip is keyed in afterwards (${lang})`, async ({ page }) => {
    const { company, menu, tables } = await venue(page)
    const { branchId } = company
    const order = await tableOrder(page, branchId, tables.T1, [menu.items.margherita])
    const paymentId = crypto.randomUUID()
    await api(page.request, paymentsApi.startCard, {
      params: { id: order.checks[0]?.id ?? '' },
      body: { paymentId, amountFils: 4_500 },
      branchId,
    })
    await api(page.request, paymentsApi.cardResult, {
      params: { id: paymentId },
      body: { result: 'approved' },
      branchId,
    })
    const words =
      lang === 'en'
        ? {
            section: 'Tips on card slips',
            add: 'Add the tip',
            amount: 'Tip written on the slip',
            done: 'Tip added',
            soFar: /Tip AED\s5\.00/,
          }
        : {
            section: 'إكراميات قسائم البطاقة',
            add: 'إضافة الإكرامية',
            amount: 'الإكرامية المكتوبة على القسيمة',
            done: 'أُضيفت الإكرامية',
            soFar: /الإكرامية .*5\.00/,
          }
    if (lang === 'ar') await useArabic(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/pos/shift')
    const slips = page.getByRole('region', { name: words.section })
    await slips.getByRole('button', { name: words.add }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel(words.amount).fill('5')
    await expectGoodPage(page)
    await dialog.getByRole('button', { name: words.add }).click()
    await expect(page.getByText(words.done).first()).toBeVisible()
    await expect(slips).toContainText(words.soFar)
    await expectGoodPage(page)
  })
}

for (const language of ['en', 'ar'] as const) {
  test(`a guest scans the bill's code and pays, and the till hears of it (${language})`, async ({
    page,
    browser,
  }) => {
    const { company, menu, tables } = await venue(page)
    await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' } })
    const order = await tableOrder(page, company.branchId, tables.T1, [menu.items.margherita])
    const checkId = order.checks[0]?.id ?? ''
    if (language === 'ar') await useArabic(page)
    await page.goto(`/pos/pay/${checkId}`)
    await page.getByRole('button', { name: language === 'ar' ? 'عرض رمز QR' : 'Show QR code' }).click()
    const dialog = page.getByRole('dialog')
    const url = await dialog.locator('svg[data-qr]').getAttribute('data-qr')
    await expectGoodPage(page)

    // The guest's own phone, which is signed in to nothing.
    const phone = await browser.newPage({ viewport: PHONE, isMobile: true, hasTouch: true })
    if (language === 'ar') await useArabic(phone)
    await phone.goto(url ?? '')
    await phone.getByRole('button', { name: language === 'ar' ? /^ادفع/ : /^Pay AED/ }).click()
    // The practice payment company's page.
    await phone.getByRole('button', { name: language === 'ar' ? 'ادفع' : 'Pay' }).click()
    await expect(
      phone.getByText(language === 'ar' ? 'تم دفع هذا الطلب' : 'This order is paid', { exact: false }),
    ).toBeVisible()

    // Nobody touched the till.
    await expect(page.getByRole('heading', { name: language === 'ar' ? 'تم الدفع' : 'Paid' })).toBeVisible()
    await phone.close()
  })
}

for (const lang of ['en', 'ar'] as const) {
  test(`a bill goes to a house account or the owner, never to a typed name (${lang})`, async ({ page }) => {
    const { company, menu, tables } = await venue(page)
    const { branchId } = company
    const words =
      lang === 'en'
        ? {
            house: 'House account',
            none: 'There is no house account yet.',
            add: 'Add a house account',
            owner: 'Owner’s account',
            who: 'Which owner, and for whom',
            take: /^Take AED/,
            paid: 'Paid',
          }
        : {
            house: 'حساب آجل',
            none: 'لا يوجد حساب آجل بعد.',
            add: 'إضافة حساب آجل',
            owner: 'حساب المالك',
            who: 'أي مالك، ولمن',
            take: /^استلام/,
            paid: 'تم الدفع',
          }
    if (lang === 'ar') await useArabic(page)
    const order = await tableOrder(page, branchId, tables.T1, [menu.items.margherita])
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`/pos/pay/${order.checks[0]?.id}`)

    await button(page, words.house).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText(words.none)
    await expect(dialog.getByRole('link', { name: words.add })).toBeVisible()
    await expect(dialog.getByRole('textbox')).toHaveCount(0)
    await expectGoodPage(page)
    await page.keyboard.press('Escape')

    await button(page, words.owner).click()
    await dialog.getByLabel(words.who).fill('Mr Khalid')
    await expectGoodPage(page)
    await dialog.getByRole('button', { name: words.take }).click()
    await expect(page.getByRole('heading', { name: words.paid })).toBeVisible()
  })
}

for (const language of ['en', 'ar'] as const) {
  const words =
    language === 'ar'
      ? {
          save: 'حفظ',
          off: 'إيقاف',
          add: 'إضافة جهاز',
          untried: /لم (تُجرَّب|يُجرَّب) بعد/,
          merchant: /حساب التاجر/,
          key: /مفتاح الربط/,
          terminal: /رقم الجهاز/,
        }
      : {
          save: 'Save',
          off: 'Switch off',
          add: 'Add a device',
          untried: /Not yet tried/,
          merchant: /Merchant account/,
          key: /API key/,
          terminal: /Terminal ID/,
        }

  test(`an owner switches pay later on and sets up a card machine (${language})`, async ({ page }) => {
    await venue(page)
    if (language === 'ar') await useArabic(page)

    await page.goto('/money/till')
    const tabby = page.locator('[data-way="tabby"]')
    await tabby.locator('summary').click()
    await expect(tabby.getByText(words.untried)).toBeVisible()
    const inputs = tabby.locator('input:not([type="checkbox"])')
    await inputs.nth(0).fill('sk_test_0000')
    await inputs.nth(1).fill('AE')
    await tabby.getByRole('button', { name: words.save, exact: true }).click()
    await expect(tabby.getByRole('button', { name: words.off, exact: true })).toBeVisible()
    await expectGoodPage(page)

    await page.goto('/settings/printers')
    await page
      .getByRole('button', { name: new RegExp(words.add) })
      .first()
      .click()
    const panel = page.getByRole('dialog')
    await panel.locator('select').first().selectOption('terminal')
    await panel.locator('input:not([type="checkbox"])').first().fill('Front card machine')
    await panel.locator('select').nth(1).selectOption('adyen')
    await expect(panel.getByText(words.untried)).toBeVisible()
    await panel.getByLabel(words.merchant).fill('PalmKitchen')
    await panel.getByLabel(words.key).fill('key-1234')
    await panel.getByLabel(words.terminal).fill('V400m-123456789')
    await panel.locator('select').nth(2).selectOption('eu')
    await expectGoodPage(page)
    await panel.getByRole('button', { name: words.save, exact: true }).click()
    await expect(panel).toBeHidden()
    await expect(page.getByText('Front card machine')).toBeVisible()
  })
}

for (const language of ['en', 'ar'] as const) {
  test(`a table pays in two bills in one go, with the rest always in sight (${language})`, async ({
    page,
  }) => {
    const { company, menu, tables } = await venue(page)
    const order = await tableOrder(page, company.branchId, tables.T1, [
      menu.items.margherita,
      menu.items.mojito,
    ])
    const split = await api(page.request, orderingApi.split, {
      params: { id: order.id },
      body: { by: 'even', ways: 2 },
      branchId: company.branchId,
    })
    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 20_000 },
      branchId: company.branchId,
    })
    if (language === 'ar') await useArabic(page)
    const ar = language === 'ar'
    await page.goto(`/pos/pay/${split.checks[0]?.id}`)
    const bills = page.getByRole('navigation', {
      name: ar ? 'حسابات هذه الطاولة' : 'The bills of this table',
    })
    await expect(bills.getByRole('link')).toHaveCount(2)

    await page.getByRole('button', { name: ar ? 'سؤال الضيف' : 'Ask the guest' }).click()
    await expect(page.getByRole('dialog')).toContainText('Would you like to leave a tip')
    await expect(page.getByRole('dialog')).toContainText('إكرامية')
    await expectGoodPage(page)
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /No, thank you/ })
      .click()

    await button(page, ar ? 'المبلغ بالضبط' : 'Exact amount').click()
    await page.getByRole('link', { name: ar ? /^التالي: / : /^Next: bill/ }).click()
    await expect(page.getByTestId('table-left')).toContainText(ar ? 'المتبقي' : 'Left to pay')
    await expectGoodPage(page)
    await button(page, ar ? 'المبلغ بالضبط' : 'Exact amount').click()
    await expect(page.getByTestId('table-left')).toContainText(ar ? 'دُفع كل' : 'is paid')
  })
}

for (const lang of ['en', 'ar'] as const) {
  test(`a price changed during a sale is said aloud before any money (${lang})`, async ({ page }) => {
    const { company, menu, tables } = await venue(page)
    const { branchId } = company
    const words =
      lang === 'en'
        ? {
            latte: /^Latte/,
            changed: 'A price changed while this sale was open.',
            use: 'Use the new price',
            all: 'All',
            pay: 'Take payment',
            send: 'Send',
          }
        : {
            latte: /^لاتيه/,
            changed: 'تغيّر سعر أثناء هذا البيع.',
            use: 'اعتماد السعر الجديد',
            all: 'All',
            pay: 'استلام الدفع',
            send: 'إرسال',
          }
    if (lang === 'ar') await useArabic(page)
    const newPrice = (priceFils: number) =>
      api(page.request, catalogApi.editItems, {
        body: { itemIds: [menu.items.latte], changes: { priceFils } },
      })
    const order = await tableOrder(page, branchId, tables.T1, [menu.items.margherita])

    // The till begins a sale. The manager changes the price on another screen.
    await page.goto('/pos/counter')
    await button(page, words.all).click()
    await page.getByRole('button', { name: words.latte }).first().click()
    const basket = page.locator('section', { has: button(page, words.pay) })
    await expect(basket).toContainText('20.00')
    await newPrice(2_500)
    const notice = page.getByRole('alert').filter({ hasText: words.changed })
    await expect(notice).toContainText('25.00')
    await expect(notice).toContainText('20.00')
    // Until somebody says yes, the basket keeps its price and takes no money.
    await expect(button(page, words.pay)).toBeDisabled()
    await expectGoodPage(page)
    await notice.getByRole('button', { name: words.use }).click()
    await expect(notice).toBeHidden()
    await expect(basket).toContainText('25.00')
    await expect(button(page, words.pay)).toBeEnabled()

    // A till that never heard of it: its line to the server for news is cut.
    const deaf = await page.context().newPage()
    await deaf.routeWebSocket(/\/api\/live/, () => undefined)
    await deaf.goto(`/pos/order/${order.id}`)
    await button(deaf, words.all).click()
    await deaf.getByRole('button', { name: words.latte }).first().click()
    await newPrice(3_000)
    await button(deaf, words.send).click()
    await expect(deaf.getByRole('alert').filter({ hasText: words.changed })).toContainText('30.00')
    const now = await api(page.request, orderingApi.order, { params: { id: order.id }, branchId })
    expect(now.lines.map((l) => l.name)).toEqual(['Margherita'])
    await expectGoodPage(deaf)
  })

  test(`a payment whose answer was lost keeps its number over a reload (${lang})`, async ({ page }) => {
    const { company, menu, tables } = await venue(page)
    const { branchId } = company
    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 20_000 },
      branchId,
    })
    const order = await tableOrder(page, branchId, tables.T1, [menu.items.margherita])
    const checkId = order.checks[0]?.id ?? ''
    const words =
      lang === 'en' ? { half: '1 of 2', exact: 'Exact amount' } : { half: '1 من 2', exact: 'المبلغ بالضبط' }
    if (lang === 'ar') await useArabic(page)
    const sent: { paymentId: string }[] = []
    // The request leaves the till and nothing comes back.
    const lost = /\/api\/payments\/checks\/[^/]+\/pay$/
    await page.route(lost, async (route) => {
      sent.push(route.request().postDataJSON())
      await route.abort()
    })
    await page.goto(`/pos/pay/${checkId}`)
    await button(page, words.half).click()
    await button(page, words.exact).click()
    await expect.poll(() => sent.length).toBe(1)
    await page.reload()
    // The till kept it: it sends it again itself, and does not ask for the money a second time.
    await expect(page.getByTestId('kept')).toBeVisible()
    await expect(button(page, words.exact)).toHaveCount(0)
    await expect.poll(() => sent.length).toBeGreaterThan(1)
    expect(new Set(sent.map((s) => s.paymentId)).size).toBe(1)
    await page.unrouteAll({ behavior: 'wait' })
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await expect(page.getByTestId('kept')).toHaveCount(0)
    const view = await api(page.request, paymentsApi.check, { params: { id: checkId }, branchId })
    expect(view.payments.map((p) => p.id)).toEqual([sent[0]?.paymentId])
  })
}

test('a gift card order whose answer got lost is the same order after loading anew', async ({
  page,
  browser,
}) => {
  const { company } = await venue(page)
  const branchId = company.branchId
  await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' } })
  await api(page.request, inboxApi.saveAccount, {
    params: { branchId },
    body: { channel: 'sms', provider: 'test', senderId: 'PALM' },
  })
  await page.goto('/money/till')
  await page.getByRole('switch', { name: 'Guests can buy gift cards for a friend online' }).click()
  await expect(page.getByRole('link', { name: /gift-card/ })).toBeVisible()

  const phone = await (await browser.newContext({ viewport: PHONE })).newPage()
  const sent: string[] = []
  await phone.route('**/api/public/payments/**', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    sent.push(route.request().postDataJSON().requestId)
    await route.fetch()
    if (sent.length === 1) await route.abort()
    else await route.continue()
  })
  const buy = async () => {
    await phone.goto(`/gift-card/${branchId}`)
    await phone.getByLabel('Their name', { exact: true }).fill('Omar')
    await phone.getByLabel('Their mobile number').fill('0505111333')
    await phone.getByLabel('Your name', { exact: true }).fill('Sara')
    await phone.getByLabel('Your mobile number').fill('0501111222')
    await phone.getByRole('button', { name: 'Pay and send' }).click()
  }
  await buy()
  await expect(phone.getByRole('alert')).toBeVisible()
  await buy()
  await expect.poll(() => sent.length).toBe(2)
  expect(sent[1]).toBe(sent[0])
})

test('money put in the drawer is counted once when the answer is lost and the button is tapped again', async ({
  page,
}) => {
  const { company } = await venue(page)
  const shift = await api(page.request, paymentsApi.openShift, {
    body: { drawer: 'Till 1', floatFils: 20_000 },
    branchId: company.branchId,
  })
  await page.goto('/pos/shift')
  // The server does it, and the till never hears.
  await page.route('**/api/payments/drawer', async (route) => {
    await route.fetch()
    await route.abort()
  })
  await button(page, 'Pay in').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Amount').fill('50')
  await dialog.getByLabel('Reason').fill('Change from the safe')
  await dialog.getByRole('button', { name: 'Pay in' }).click()
  await expect(page.getByText('No connection to the server').first()).toBeVisible()
  await page.unrouteAll({ behavior: 'wait' })
  await dialog.getByRole('button', { name: 'Pay in' }).click()
  await expect(dialog).toBeHidden()

  const counted = await api(page.request, paymentsApi.countShift, {
    params: { id: shift.id },
    body: { notes: [{ fils: 5_000, count: 5 }] },
    branchId: company.branchId,
  })
  expect(counted.differenceFils).toBe(0)
})

for (const lang of ['en', 'ar'] as const) {
  test(`the till sends the amount to a card machine, and a lost answer needs a reason (${lang})`, async ({
    page,
    baseURL,
  }) => {
    const { company, menu, tables } = await venue(page)
    const branchId = company.branchId
    await api(page.request, devicesApi.addPeripheral, {
      branchId,
      body: { kind: 'terminal', name: 'Front', connection: 'test', provider: 'test', routes: [] },
    })
    const { settings } = await api(page.request, paymentsApi.till, { branchId })
    await api(page.request, paymentsApi.saveTillSettings, {
      branchId,
      body: { ...settings, terminal: 'connected' },
    })
    const { pairingCode } = await api(page.request, identityApi.createDevice, {
      body: { name: 'Back office PC', kind: 'bridge' },
      branchId,
    })
    const bridge = await bridgeFor(baseURL ?? '', pairingCode)
    await tableOrder(page, branchId, tables.T1, [menu.items.margherita])
    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 20_000 },
      branchId,
    })
    if (lang === 'ar') await useArabic(page)
    const words = JSON.parse(
      readFileSync(`apps/web/src/shared/i18n/locales/payments/${lang}.json`, 'utf8'),
    ) as Record<string, string>
    const say = (key: string) => words[key] as string
    const card = page.getByRole('button', { name: new RegExp(`^${say('method.card')} ·`) })
    const part = page.getByLabel(say('pay.other_amount'))

    await page.goto('/pos/till')
    await page.getByRole('button', { name: /T1/ }).first().click()

    // The test machine gives no answer for an amount ending in 13 fils.
    await part.fill('10.13')
    await part.press('Tab')
    await card.click()
    await expect(page.getByText(say('doubt.title.card'))).toBeVisible()
    await expectGoodPage(page)
    await button(page, say('doubt.card_taken')).click()
    const why = page.getByRole('dialog')
    const record = why.getByRole('button', { name: say('doubt.card_taken') })
    await expect(record).toBeDisabled()
    await why.getByLabel(say('doubt.why')).fill('The slip says approved')
    await record.click()
    await expect(page.getByText(say('doubt.title.card'))).toBeHidden()
    await expect(page.getByText(say('pay.unconfirmed'))).toBeVisible()

    // The rest is approved: the bill is paid without anybody saying so.
    await card.click()
    await expect(page.getByRole('heading', { name: say('pay.paid') })).toBeVisible()
    await bridge.stop()
  })
}

for (const lang of ['en', 'ar'] as const) {
  test(`a bill uses only its own deposit, says what is left, and counts it once (${lang})`, async ({
    page,
  }) => {
    const { company, menu, tables } = await venue(page)
    const branchId = company.branchId
    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 100_000 },
      branchId,
    })
    await api(page.request, paymentsApi.takeDeposit, {
      body: { paymentId: crypto.randomUUID(), method: 'cash', amountFils: 40_000, detail: 'Omar, Friday' },
      branchId,
    })
    await tableOrder(page, branchId, tables.T1, [menu.items.margherita])
    if (lang === 'ar') await useArabic(page)
    const words = JSON.parse(
      readFileSync(`apps/web/src/shared/i18n/locales/payments/${lang}.json`, 'utf8'),
    ) as Record<string, string>
    const say = (key: string) => words[key] as string

    await page.goto('/pos/till')
    await page.getByRole('button', { name: /T1/ }).first().click()
    // Another party's deposit is not one tap away: it is searched by name and asked about.
    await button(page, say('method.deposit')).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('Omar, Friday')).toBeHidden()
    await dialog.getByRole('button', { name: say('deposit.others') }).click()
    await dialog.getByLabel(say('deposit.search')).fill('Omar')
    await dialog.getByRole('button', { name: 'Omar, Friday' }).click()
    await page.getByRole('button', { name: say('deposit.use_it') }).click()
    await expect(page.getByRole('dialog').getByText('Omar, Friday')).toBeVisible()
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /\d\.\d\d/ })
      .first()
      .click()
    await expect(page.getByRole('heading', { name: say('pay.paid') })).toBeVisible()

    // What was not needed is said on the till until it is given back.
    await page.goto('/pos/till')
    await page.getByRole('link', { name: say('deposit.to_return_one') }).click()
    await expect(page.getByText(say('deposit.bill_paid'))).toBeVisible()
    await expectGoodPage(page)

    await page.goto('/money/payments')
    await expect(page.getByText(say('list.total_hint'))).toBeVisible()
    // 400.00 of deposit came in. Using part of it on the bill brought nothing new.
    await expect(page.getByText(say('list.total')).locator('..')).toContainText('400.00')
  })
}

for (const lang of ['en', 'ar'] as const) {
  test(`a fair split: one share at the till, the other from a phone, to the fil (${lang})`, async ({
    page,
    browser,
  }) => {
    const { company, menu, tables } = await venue(page)
    const branchId = company.branchId
    const order = await tableOrder(page, branchId, tables.T1, [menu.items.margherita, menu.items.mojito])
    const checkId = order.checks[0]?.id ?? ''
    await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' }, branchId })
    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 20_000 },
      branchId,
    })
    const words = (name: string) =>
      JSON.parse(readFileSync(`apps/web/src/shared/i18n/locales/${name}/${lang}.json`, 'utf8')) as Record<
        string,
        string
      >
    const till = words('payments')
    const guest = words('guest')
    const say = (key: string) => till[key] as string
    const person = (n: number) => say('fair.person').replace('{number}', String(n))

    if (lang === 'ar') await useArabic(page)
    await page.goto(`/pos/pay/${checkId}`)
    await button(page, say('fair.open')).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: say('fair.confirm') }).click()
    // The first one drinks: the mojito is theirs alone.
    const first = dialog.getByRole('listitem', { name: person(1), exact: true })
    await first.getByRole('button', { name: say('fair.drinks') }).click()
    await expectGoodPage(page)
    const take = first.getByRole('button', { name: new RegExp(say('fair.take').replace(' {amount}', '')) })
    await expect(take).toBeEnabled()
    await take.click()
    await button(page, say('pay.exact')).click()
    await expect(page.getByTestId('open')).toBeVisible()

    const { url } = await api(page.request, orderingApi.payQr, { params: { id: checkId }, branchId })
    const context = await browser.newContext({ viewport: PHONE })
    const phone = await context.newPage()
    if (lang === 'ar') await useArabic(phone)
    await phone.goto(new URL(url ?? '').pathname)
    await phone.getByRole('button', { name: guest['fair.open'] as string }).click()
    const sheet = phone.getByRole('dialog')
    const second = sheet.getByRole('listitem', { name: person(2), exact: true })
    await expect(sheet.getByRole('listitem', { name: person(1), exact: true })).toContainText(
      (guest['fair.paid'] as string).replace(' {amount}', ''),
    )
    await expectGoodPage(phone)
    await second
      .getByRole('button', { name: new RegExp((guest['fair.pay'] as string).replace(' {amount}', '')) })
      .click()
    await phone.locator('button[value="pay"]').click()
    await context.close()

    await page.reload()
    await expect(page.getByRole('heading', { name: say('pay.paid') })).toBeVisible()
  })
}
