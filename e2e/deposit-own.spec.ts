import { readFileSync } from 'node:fs'
import { orderingApi, paymentsApi } from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const DEPOSIT = 2_000
const money = (fils: number) => (fils / 100).toFixed(2)

const words = (module: string, lang: string) => {
  const all = JSON.parse(
    readFileSync(`apps/web/src/shared/i18n/locales/${module}/${lang}.json`, 'utf8'),
  ) as Record<string, string>
  return (key: string) => {
    const text = all[key]
    if (!text) throw new Error(`No text ${module}:${key} in ${lang}`)
    return text
  }
}

async function venue(page: Page) {
  const company = await signUp(page)
  const { menu } = await stockVenue(company)
  const branchId = company.branchId
  await api(page.request, paymentsApi.openShift, {
    body: { drawer: 'Till 1', floatFils: 20_000 },
    branchId,
  })
  /** An order to take away with a deposit already held for it. */
  const order = async (customerName: string) => {
    const opened = await api(page.request, orderingApi.openOrder, {
      body: { channel: 'phone', customerName },
      branchId,
    })
    const full = await api(page.request, orderingApi.addLines, {
      params: { id: opened.id },
      body: { lines: [{ menuItemId: menu.items.margherita ?? '', qty: 1_000 }], send: true },
      branchId,
    })
    await api(page.request, orderingApi.takeOrderDeposit, {
      params: { id: opened.id },
      body: { paymentId: crypto.randomUUID(), method: 'cash', amountFils: DEPOSIT },
      branchId,
    })
    const checkId = full.checks[0]?.id ?? ''
    const { openFils } = await api(page.request, paymentsApi.check, { params: { id: checkId }, branchId })
    return { id: opened.id, checkId, openFils }
  }
  return { branchId, order }
}

for (const lang of ['en', 'ar'] as const) {
  test(`an order's own deposit comes off by itself, and never stays unanswered (${lang})`, async ({
    page,
  }) => {
    const { branchId, order } = await venue(page)
    const pay = words('payments', lang)
    const sell = words('ordering', lang)
    const first = await order('Hessa')
    const second = await order('Khalid')
    const third = await order('Rana')
    if (lang === 'ar') await useArabic(page)
    const cash = page.getByRole('region', { name: pay('method.cash') })
    const held = page.getByRole('region', { name: pay('pay.deposit_held') })
    const exact = page.getByRole('button', { name: pay('pay.exact') })

    // Every button asks what is left, and one tap on cash takes the deposit with it.
    await page.goto(`/pos/pay/${first.checkId}`)
    await expect(cash.getByRole('heading')).toContainText(money(first.openFils - DEPOSIT))
    await expect(page.getByTestId('open')).toContainText(money(first.openFils - DEPOSIT))
    await expect(held).toContainText(money(DEPOSIT))
    await expectGoodPage(page)
    await exact.click()
    await expect(page.getByRole('heading', { name: pay('pay.paid') })).toBeVisible()
    const paid = await api(page.request, paymentsApi.check, { params: { id: first.checkId }, branchId })
    expect(paid.payments.map((p) => [p.method, p.amountFils]).sort()).toEqual(
      [
        ['cash', first.openFils - DEPOSIT],
        ['deposit', DEPOSIT],
      ].sort(),
    )

    // Set aside on purpose: a reason, and the screen says what happens to the money.
    await page.goto(`/pos/pay/${second.checkId}`)
    await held.getByRole('button', { name: pay('deposit.set_aside') }).click()
    const dialog = page.getByRole('dialog')
    const save = dialog.getByRole('button', { name: pay('deposit.set_aside'), exact: true })
    await dialog.getByRole('radio', { name: pay('deposit.keep') }).check()
    await expect(save).toBeDisabled()
    await dialog.getByLabel(pay('deposit.reason')).fill('For the next cake')
    await expectGoodPage(page)
    await save.click()
    await expect(page.getByText(pay('deposit.kept_note'))).toBeVisible()
    await expect(cash.getByRole('heading')).toContainText(money(second.openFils))
    await exact.click()
    await expect(page.getByRole('heading', { name: pay('pay.paid') })).toBeVisible()
    // Kept for later is answered: the till does not ask for it to be given back.
    const held_ = await api(page.request, paymentsApi.deposits, { branchId })
    expect(held_.filter((d) => d.leftFils === DEPOSIT && d.toReturn)).toHaveLength(0)

    // Calling an order off asks about its deposit too.
    await page.goto(`/pos/order/${third.id}`)
    await page.getByRole('button', { name: sell('more.title'), exact: true }).click()
    await page
      .getByRole('dialog')
      .getByRole('button', { name: sell('more.cancel') })
      .click()
    const form = page.getByRole('dialog')
    await form.getByRole('textbox').fill('Changed their mind')
    await form.getByRole('button', { name: sell('cancel.made_no') }).click()
    const confirm = form.getByRole('button', { name: sell('more.cancel'), exact: true })
    await expect(confirm).toBeDisabled()
    await form.getByRole('radio', { name: pay('deposit.give_now') }).check()
    await expectGoodPage(page)
    await confirm.click()
    // Given back is said and then done on the deposits page.
    await expect(page).toHaveURL(/\/pos\/deposits/)
    await expect(page.getByText(pay('deposit.give_this_back'), { exact: true })).toBeVisible()
  })
}
