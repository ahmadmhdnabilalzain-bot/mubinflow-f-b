import { identityApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import type { Browser, Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const WORDS = {
  en: {
    everything: 'Everything',
    why: 'Why?',
    show: 'Show what goes back',
    give: /^Give back AED/,
    pin: 'Confirm',
    done: 'Done on the terminal',
    given: /given back/,
  },
  ar: {
    everything: 'كل الأصناف',
    why: 'ما السبب؟',
    show: 'عرض المبلغ المعاد',
    give: /^إعادة .*\d/,
    pin: 'تأكيد',
    done: 'تم على الجهاز',
    given: /أُعيد/,
  },
} satisfies Record<'en' | 'ar', Record<string, string | RegExp>>

/** A bill paid by card, and a cashier who needs the manager to give money back. */
async function cardBill(page: Page, browser: Browser, language: 'en' | 'ar') {
  const company = await signUp(page)
  const { menu, tables } = await stockVenue(company)
  const branchId = company.branchId
  const person = (name: string, builtinRole: 'cashier' | 'manager', pin: string, email?: string) =>
    api(page.request, identityApi.createUser, {
      body: {
        name,
        pin,
        language,
        ...(email ? { email, password: 'correct horse battery' } : {}),
        roles: [{ branchId, builtinRole, roleId: null }],
      },
    })
  const email = `cashier-${crypto.randomUUID().slice(-12)}@example.com`
  await person('Mona', 'cashier', '3141', email)
  await person('Omar', 'manager', '9753')
  const order = await api(page.request, orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T1 ?? ''] },
    branchId,
  })
  const full = await api(page.request, orderingApi.addLines, {
    params: { id: order.id },
    body: { lines: [{ menuItemId: menu.items.margherita ?? '', qty: 1_000 }], send: true },
    branchId,
  })
  const paymentId = crypto.randomUUID()
  await api(page.request, paymentsApi.startCard, {
    params: { id: full.checks[0]?.id ?? '' },
    body: { paymentId, amountFils: full.checks[0]?.totals.totalFils ?? 0 },
    branchId,
  })
  const paid = await api(page.request, paymentsApi.cardResult, {
    params: { id: paymentId },
    body: { result: 'approved' },
    branchId,
  })
  const till = await (await browser.newContext()).newPage()
  if (language === 'ar') await useArabic(till)
  await api(till.request, identityApi.login, { body: { email, password: 'correct horse battery' } })
  return { till, invoiceId: paid.invoiceId ?? '', branchId }
}

for (const language of ['en', 'ar'] as const) {
  const words = WORDS[language]
  const ask = async (till: Page, invoiceId: string) => {
    await till.goto('/pos/till')
    await till.goto(`/pos/refund/${invoiceId}`)
    // Each line says what it cost, so that two alike are told apart.
    await expect(till.getByRole('listitem').filter({ hasText: /Margherita|مارغريتا/ })).toContainText('45.00')
    await till.getByRole('button', { name: words.everything, exact: true }).click()
    await till.getByLabel(words.why).fill('Wrong table')
    await till.getByRole('button', { name: words.show, exact: true }).click()
    await till.getByRole('button', { name: words.give }).click()
  }
  const pinBox = (till: Page) =>
    till.getByRole('dialog').filter({ has: till.getByRole('button', { name: words.pin }) })

  test(`a card refund asks the manager once, before the terminal (${language})`, async ({
    page,
    browser,
  }) => {
    const { till, invoiceId } = await cardBill(page, browser, language)
    await ask(till, invoiceId)
    await expect(pinBox(till)).toBeVisible()
    await till.keyboard.type('9753')
    await till.keyboard.press('Enter')
    await till.getByRole('button', { name: words.done, exact: true }).click()
    // No second question: the money has already left the terminal.
    await expect(till.getByRole('status').filter({ hasText: words.given })).toBeVisible()
    await expect(pinBox(till)).toHaveCount(0)
    await expectGoodPage(till)
  })

  test(`going back closes the manager's box and gives nothing back (${language})`, async ({
    page,
    browser,
  }) => {
    const { till, invoiceId, branchId } = await cardBill(page, browser, language)
    await ask(till, invoiceId)
    await expect(pinBox(till)).toBeVisible()
    await till.goBack()
    await expect(till.getByRole('dialog')).toHaveCount(0)
    const view = await api(page.request, paymentsApi.refundView, { params: { id: invoiceId }, branchId })
    expect(view.givenBackFils).toBe(0)
  })
}

test('a card deposit is given back with one manager PIN too', async ({ page, browser }) => {
  const { till, branchId } = await cardBill(page, browser, 'en')
  await api(page.request, paymentsApi.takeDeposit, {
    body: { paymentId: crypto.randomUUID(), method: 'card', amountFils: 5_000, detail: 'Mariam, Saturday' },
    branchId,
  })
  await till.goto('/pos/deposits')
  await till.getByRole('button', { name: 'Give back', exact: true }).click()
  const dialog = till.getByRole('dialog', { name: 'Give back' })
  await dialog.getByRole('textbox').fill('Booking cancelled')
  await dialog.getByRole('button').last().click()
  const pin = till.getByRole('button', { name: 'Confirm', exact: true })
  await expect(pin).toBeVisible()
  await till.keyboard.type('9753')
  await till.keyboard.press('Enter')
  await expect(pin).toHaveCount(0)
  // Now the terminal: saying it is done asks for nobody again.
  await dialog.getByRole('button').last().click()
  await expect(till.getByRole('dialog')).toHaveCount(0)
  expect(await api(page.request, paymentsApi.deposits, { branchId })).toEqual([])
})
