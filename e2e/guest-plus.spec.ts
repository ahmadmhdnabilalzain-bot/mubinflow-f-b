import { catalogApi, floorApi, orderingApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

/** Set MF_LOOK to a folder to keep pictures of these journeys and look at them. */
const PHONE = { width: 390, height: 844 }

for (const arabic of [false, true]) {
  const w = arabic
    ? {
        latte: 'لاتيه',
        pizza: 'مارغريتا',
        set: 'وجبة الغداء',
        steak: 'ستيك بالوزن',
        add: (n: string) => `أضف ${n}`,
        more: /لاتيه/,
        edit: (n: string) => `عدّل ${n}`,
        note: 'ملاحظة على هذا الطبق',
        save: /^حفظ/,
        basket: /^اعرض طلبك/,
        send: /^أرسل/,
        close: 'إغلاق',
        quantity: 'الكمية',
      }
    : {
        latte: 'Latte',
        pizza: 'Margherita',
        set: 'Lunch set',
        steak: 'Steak by weight',
        add: (n: string) => `Add ${n}`,
        more: /Latte/,
        edit: (n: string) => `Edit ${n}`,
        note: 'A note about this dish',
        save: /^Save/,
        basket: /^See your order/,
        send: /^Send to the kitchen/,
        close: 'Close',
        quantity: 'Quantity',
      }
  test(`a plus beside each dish puts it in the basket (${arabic ? 'ar' : 'en'})`, async ({
    page,
    browser,
  }) => {
    const company = await signUp(page)
    const { tables, menu } = await stockVenue(company)
    const cards = await api(page.request, floorApi.qrCards, { branchId: company.branchId })
    const address = new URL(cards.find((c) => c.tableId === tables.T1)?.url ?? '').pathname
    const context = await browser.newContext({ viewport: PHONE, locale: arabic ? 'ar-AE' : 'en-AE' })
    const guest = await context.newPage()
    await guest.goto(address)
    const plus = (name: string) => guest.getByRole('button', { name: w.add(name), exact: true })
    await expect(plus(w.latte)).toBeVisible()
    const box = await plus(w.latte).boundingBox()
    expect(Math.min(box?.width ?? 0, box?.height ?? 0)).toBeGreaterThanOrEqual(48)
    // Weighed by a person: no plus.
    await expect(plus(w.steak)).toHaveCount(0)
    await expectGoodPage(guest)

    // Nothing has to be chosen: in at once, and the plus becomes minus, number, plus.
    await plus(w.latte).click()
    const dialog = guest.getByRole('dialog')
    await expect(dialog).toHaveCount(0)
    const row = guest
      .getByRole('listitem')
      .filter({ has: guest.getByRole('button', { name: w.edit(w.latte) }) })
    const qty = row.getByRole('status', { name: w.quantity })
    await expect(qty).toHaveText('1')
    const buttons = row.getByRole('button', { name: w.more })
    await buttons.last().click()
    await expect(qty).toHaveText('2')
    // Row, edit, minus, plus: minus is the second from the end.
    await buttons.nth((await buttons.count()) - 2).click()
    await expect(qty).toHaveText('1')

    // A set meal is put together first.
    await plus(w.set).click()
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: w.close }).click()

    // "Edit" opens the dish with what was chosen, for a note.
    await plus(w.pizza).click()
    await guest.getByRole('button', { name: w.edit(w.pizza) }).click()
    await dialog.getByLabel(w.note).fill('no basil')
    await dialog.getByRole('button', { name: w.save }).click()
    await expectGoodPage(guest)
    if (process.env.MF_LOOK) {
      await guest.screenshot({ path: `${process.env.MF_LOOK}/plus-${arabic ? 'ar' : 'en'}.png` })
    }

    // The same from the basket, which comes back afterwards.
    await guest.getByRole('button', { name: w.basket }).click()
    await expect(dialog).toContainText('no basil')
    await dialog.getByRole('button', { name: w.edit(w.pizza) }).click()
    await expect(dialog.getByLabel(w.note)).toHaveValue('no basil')
    await dialog.getByLabel(w.note).fill('extra crispy')
    await dialog.getByRole('button', { name: w.save }).click()
    await expect(dialog).toContainText('extra crispy')
    await dialog.getByRole('button', { name: w.send }).click()
    await expect
      .poll(
        async () =>
          (await api(page.request, orderingApi.board, { branchId: company.branchId })).orders.length,
      )
      .toBe(1)

    // Sold out: no plus.
    await api(page.request, catalogApi.setAvailability, {
      body: { itemId: menu.items.latte, action: 'sold_out', for: 'today' },
      branchId: company.branchId,
    })
    await guest.reload()
    await expect(plus(w.pizza)).toBeVisible()
    await expect(plus(w.latte)).toHaveCount(0)
    await context.close()
  })
}
