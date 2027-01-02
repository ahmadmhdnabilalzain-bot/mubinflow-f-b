import { catalogApi, identityApi, inboxApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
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
          }
        : {
            title: 'أرسل بطاقة هدية',
            friend: 'اسمه',
            friendPhone: 'رقم هاتفه المتحرك',
            you: 'اسمك',
            yourPhone: 'رقم هاتفك المتحرك',
            pay: 'ادفع وأرسل',
            sent: 'بطاقة هديتك في الطريق',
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
    await expectGoodPage(phone)
    await guest.close()
  })
}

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
    stuck: 'مبلغ مستلم دون فاتورة',
    apply: 'أضِفه إلى الفاتورة',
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
    const basket = page.getByRole('region', { name: lang === 'en' ? 'This sale' : 'هذه العملية' })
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
            refused: 'لاتيه: المتبقي 1 فقط',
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
        ? { exact: 'Exact amount', paid: 'Paid', print: 'Print receipt', close: 'Close' }
        : { exact: 'المبلغ بالضبط', paid: 'تم الدفع', print: 'طباعة الإيصال', close: 'إغلاق' }
    await page.goto(`/pos/pay/${checkId}`)
    await button(page, words.exact).click()
    await button(page, words.print).click()
    await expect(page).toHaveURL(/\/print\/receipt\//)
    const receipt = page.url()
    await button(page, words.close).click()
    await expect(page).toHaveURL(new RegExp(`/pos/pay/${checkId}$`))
    await expect(page.getByRole('heading', { name: words.paid })).toBeVisible()

    // Opened on its own, as after a reload on a screen with no Back button.
    await page.goto(receipt)
    await button(page, words.close).click()
    await expect(page).toHaveURL(/\/pos\/till$/)
  })
}
