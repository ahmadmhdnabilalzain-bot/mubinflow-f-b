import { catalogApi, floorApi, orderingApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test } from './support/fixtures.ts'
import { addSimpleDish, stockVenue } from './support/venue.ts'

/** Set MF_LOOK to a folder to keep pictures of these journeys and look at them. */
const PHONE = { width: 390, height: 844 }

for (const arabic of [false, true]) {
  const w = arabic
    ? {
        latte: 'لاتيه',
        coffee: 'إسبريسو',
        pizza: 'مارغريتا',
        set: 'وجبة الغداء',
        steak: 'ستيك بالوزن',
        add: (n: string) => `أضف ${n}`,
        more: (n: string) => `أكثر بواحد من ${n}`,
        less: (n: string) => `أقل بواحد من ${n}`,
        add_line: /^أضف ·/,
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
        coffee: 'Espresso',
        pizza: 'Margherita',
        set: 'Lunch set',
        steak: 'Steak by weight',
        add: (n: string) => `Add ${n}`,
        more: (n: string) => `One more ${n}`,
        less: (n: string) => `One less ${n}`,
        add_line: /^Add ·/,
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
    await addSimpleDish(company, menu, { name: 'Espresso', nameAr: 'إسبريسو', priceFils: 1_200 })
    const cards = await api(page.request, floorApi.qrCards, { branchId: company.branchId })
    const address = new URL(cards.find((c) => c.tableId === tables.T1)?.url ?? '').pathname
    const context = await browser.newContext({ viewport: PHONE, locale: arabic ? 'ar-AE' : 'en-AE' })
    const guest = await context.newPage()
    await guest.goto(address)
    const plus = (name: string) => guest.getByRole('button', { name: w.add(name), exact: true })
    await expect(plus(w.coffee)).toBeVisible()
    const box = await plus(w.coffee).boundingBox()
    expect(Math.min(box?.width ?? 0, box?.height ?? 0)).toBeGreaterThanOrEqual(48)
    // Beside the name, not at the foot of the row.
    const name = await guest.getByRole('button', { name: new RegExp(`^${w.coffee}`) }).boundingBox()
    expect((box?.y ?? 0) - (name?.y ?? 0)).toBeLessThan(20)
    // A dish with sizes says what each costs, once.
    const pizza = guest.getByRole('button', { name: new RegExp(`^${w.pizza}`) })
    expect((await pizza.innerText()).match(/45\.00/g)).toHaveLength(1)
    // Weighed by a person: no plus.
    await expect(plus(w.steak)).toHaveCount(0)
    await expectGoodPage(guest)

    // Nothing has to be chosen: in at once, with the number and a minus under the plus.
    await plus(w.coffee).click()
    const dialog = guest.getByRole('dialog')
    await expect(dialog).toHaveCount(0)
    const row = guest
      .getByRole('listitem')
      .filter({ has: guest.getByRole('button', { name: w.edit(w.coffee) }) })
    const qty = row.getByRole('status', { name: w.quantity })
    await expect(qty).toHaveText('1')
    await row.getByRole('button', { name: w.more(w.coffee) }).click()
    await expect(qty).toHaveText('2')
    await row.getByRole('button', { name: w.less(w.coffee) }).click()
    await expect(qty).toHaveText('1')

    // A milk to choose, even with a usual one: the dish opens first.
    await plus(w.latte).click()
    await dialog.getByRole('button', { name: w.add_line }).click()

    // A set meal is put together first.
    await plus(w.set).click()
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: w.close }).click()

    // "Edit" opens the dish with what was chosen, for a note.
    await plus(w.pizza).click()
    await dialog.getByRole('button', { name: w.add_line }).click()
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
