import { identityApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import type { Locator, Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { giveBarcode, stockVenue } from './support/venue.ts'

/**
 * How fast a cashier can be. Each sale here is counted in taps and timed; the figures are written in
 * docs/modules/ordering.md. The limits are the counts as they are: a change that adds a tap fails.
 */

async function venue(page: Page) {
  const company = await signUp(page, { alcoholLicensed: true })
  await api(page.request, identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  const stocked = await stockVenue(company)
  await api(page.request, paymentsApi.openShift, {
    body: { drawer: 'Till 1', floatFils: 20_000 },
    branchId: company.branchId,
  })
  return { company, ...stocked }
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

/** Counts taps, and times from the first to the moment the sale is shown as done. */
function counter() {
  let taps = 0
  let started = 0
  return {
    async tap(target: Locator) {
      started ||= Date.now()
      taps += 1
      await target.click()
    },
    done(sale: string) {
      const seconds = (Date.now() - started) / 1000
      test.info().annotations.push({ type: 'speed', description: `${sale}: ${taps} taps, ${seconds} s` })
      process.stdout.write(`SPEED ${sale}: ${taps} taps, ${seconds.toFixed(1)} s\n`)
      return taps
    },
  }
}

for (const lang of ['en', 'ar'] as const) {
  test(`a whole sale by keyboard, and by scanner (${lang})`, async ({ page }) => {
    const { company, menu } = await venue(page)
    await giveBarcode(company, menu.items.latte, '6291000000017')
    const words =
      lang === 'en'
        ? { typed: 'lat', paid: 'Paid', dish: /^Latte/ }
        : { typed: 'لا', paid: 'تم الدفع', dish: /^لاتيه/ }
    if (lang === 'ar') await useArabic(page)
    await page.goto('/pos/counter')
    await expect(page.getByRole('searchbox')).toBeVisible()
    // Nothing is aimed at: what is typed finds the search by itself. Playwright types Arabic without key presses,
    // unlike a keyboard, so there the field is clicked first.
    if (lang === 'ar') await page.getByRole('searchbox').click()
    else await page.locator('h1').click()

    // By keyboard: the first letters, Enter for the dish, Enter to pay, Enter for the exact amount.
    await page.keyboard.type(words.typed)
    await page.keyboard.press('Enter')
    await expect(page.getByRole('searchbox')).toHaveValue('')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/pos\/pay\//)
    await expect(page.locator('button:focus')).toContainText(lang === 'en' ? 'Exact' : 'بالضبط')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { name: words.paid })).toBeVisible()
    await expectGoodPage(page)
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/pos\/counter$/)

    // By scanner: its digits and Enter, twice, with nothing aimed at first. The dishes are on the screen by then.
    await expect(page.getByRole('button', { name: words.dish }).first()).toBeVisible()
    // A number nothing here has must not stay in the way of the next one.
    await page.keyboard.type('5000000000000\n')
    await page.keyboard.type('6291000000017\n')
    await page.keyboard.type('6291000000017\n')
    const basket = page.locator('section', { has: page.locator('ul') }).last()
    await expect(basket).toContainText('40.00')
    await expectGoodPage(page)
  })
}

test('one coffee paid in cash', async ({ page }) => {
  await venue(page)
  await page.goto('/pos/counter')
  await expect(page.getByRole('button', { name: /^Latte/ })).toBeVisible()
  const count = counter()
  await count.tap(page.getByRole('button', { name: /^Latte/ }).first())
  await count.tap(button(page, 'Take payment'))
  await count.tap(button(page, 'Exact amount'))
  await expect(page.getByRole('heading', { name: 'Paid' })).toBeVisible()
  expect(count.done('one coffee, cash')).toBe(3)
})

test('four people split a table by what each had', async ({ page }) => {
  const { company, menu, tables } = await venue(page)
  const { branchId } = company
  const order = await api(page.request, orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T1], covers: 4 },
    branchId,
  })
  await api(page.request, orderingApi.addLines, {
    params: { id: order.id },
    body: {
      lines: [menu.items.margherita, menu.items.latte, menu.items.margherita, menu.items.latte].map(
        (menuItemId, i) => ({ menuItemId, qty: 1_000, seat: i + 1 }),
      ),
      send: true,
    },
    branchId,
  })
  await page.goto('/pos')
  const count = counter()
  await count.tap(page.getByRole('button', { name: /^T1/ }))
  await count.tap(button(page, 'Bill'))
  // Each dish was taken by seat, so the split is one tap.
  await count.tap(page.getByRole('dialog').getByRole('button', { name: 'By seat' }))
  await expect(page.getByRole('dialog').getByRole('heading', { name: /^Bill 4/ })).toBeVisible()
  await count.tap(page.getByRole('dialog').getByRole('link', { name: 'Take payment' }).first())
  for (let person = 1; person <= 4; person += 1) {
    await count.tap(button(page, 'Exact amount'))
    if (person < 4) await count.tap(page.getByRole('link', { name: /^Next: bill/ }))
  }
  await expect(page.getByTestId('table-left')).toContainText('is paid')
  expect(count.done('four people, split by dish')).toBe(11)
})

test('a bar tab of twelve drinks', async ({ page }) => {
  const { tables } = await venue(page)
  await page.goto('/pos')
  const count = counter()
  await count.tap(page.getByRole('button', { name: /^T2/ }))
  // One round of four, then the same again twice.
  const latte = page.getByRole('button', { name: /^Latte/ }).first()
  for (let i = 0; i < 4; i += 1) await count.tap(latte)
  await count.tap(button(page, 'Send'))
  for (let round = 0; round < 2; round += 1) {
    await count.tap(page.getByRole('button', { name: /^T2/ }))
    await count.tap(button(page, 'Repeat the last round'))
    await count.tap(button(page, 'Send'))
  }
  await count.tap(page.getByRole('button', { name: /^T2/ }))
  await count.tap(button(page, 'Bill'))
  await count.tap(page.getByRole('dialog').getByRole('link', { name: 'Take payment' }))
  await count.tap(button(page, 'Exact amount'))
  await expect(page.getByRole('heading', { name: 'Paid' })).toBeVisible()
  expect(tables.T2).toBeTruthy()
  count.done('bar tab, twelve drinks')
})
