import { floorApi, guestOrderingApi, identityApi, paymentsApi } from '@mubinflow/contracts'
import { decodeQr } from './support/decode-qr.ts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

const HALL = { name: 'Hall', nameAr: 'الصالة', count: 12, seats: 4 }
const OUTSIDE = { name: 'Outside', nameAr: 'الجلسة الخارجية', count: 6, seats: 4, outdoor: true }

test('a new venue sets up its tables, arranges them and prints a code for each', async ({ page }) => {
  const { branchId } = await signUp(page)
  const plan = () => api(page.request, floorApi.getPlan, { branchId })
  await page.goto('/floor')
  await page.getByRole('button', { name: 'Create 18 tables' }).click()
  await expect(page.getByRole('group', { name: 'Floor plan of Hall' })).toBeVisible()
  await expect(page.locator('[data-table]')).toHaveCount(12)

  const first = page.locator('[data-table="1"]')
  const before = (await plan()).tables.find((t) => t.name === '1')
  const box = await first.boundingBox()
  if (!box || !before) throw new Error('no table')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 200, { steps: 8 })
  await page.mouse.up()
  await expect
    .poll(async () => (await plan()).tables.find((t) => t.name === '1')?.y)
    .toBeGreaterThan(before.y + 100)

  await page.locator('[data-table="2"]').focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.press('r')
  await expect
    .poll(async () => (await plan()).tables.find((t) => t.name === '2'))
    .toMatchObject({ y: 70, width: 100, rotation: 15 })

  await page.locator('[data-table="3"]').click()
  await page.getByLabel('Name or number').fill('Window')
  await page.getByRole('button', { name: 'Round' }).click()
  await page.getByRole('button', { name: 'Save table' }).click()
  await expect(page.locator('[data-table="Window"]')).toBeVisible()
  await expectGoodPage(page)

  const me = await api(page.request, identityApi.me)
  const [brand] = me.brands
  await api(page.request, identityApi.saveBrand, {
    params: { id: brand?.id ?? '' },
    body: { name: brand?.name ?? '', color: '#8a1c7c' },
  })
  await page.getByRole('link', { name: 'Print table cards' }).click()
  await expect(page.locator('[data-card]')).toHaveCount(18)
  // The brand's colour is on the card, and the table is called what it is.
  await expect(page.locator('[data-brand-band]').first()).toHaveCSS('background-color', 'rgb(138, 28, 124)')
  await expect(page.locator('[data-card="Window"]')).toContainText('Table Window')
  const cards = await api(page.request, floorApi.qrCards, { branchId })
  for (const card of cards) {
    const svg = page.locator(`[data-card="${card.name}"] svg`)
    const size = Number((await svg.getAttribute('viewBox'))?.split(' ')[2])
    const path = (await svg.locator('path').getAttribute('d')) ?? ''
    // What is printed on each card says exactly that table's own address.
    expect(decodeQr(path, size)).toBe(card.url)
  }
  // No online payment is connected here, so the card does not promise it.
  await expect(page.locator('[data-card="Window"]')).toContainText('Scan to see the menu and order')
  await expect(page.locator('[data-card="Window"]')).toContainText('امسح الرمز')
  await page.getByLabel('Card size').selectOption('small')
  await expectGoodPage(page)
  await page.emulateMedia({ media: 'print' })
  await expect(page.getByRole('button', { name: /Print 18 cards/ })).toBeHidden()
  await expect(page.locator('[data-card]').first()).toBeVisible()
  // Eighteen small cards are two sheets of ten: no blank one comes out after them.
  const paper = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString('latin1')
  expect(paper.match(/\/Type \/Page\b/g)).toHaveLength(2)
  await page.emulateMedia({ media: 'screen' })

  const old = cards[0]
  await page.goto('/floor')
  await page.locator('[data-table="1"]').click()
  await page.getByRole('button', { name: 'New code' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'New code' }).click()
  await expect(page.getByText('New code made').first()).toBeVisible()
  expect((await api(page.request, floorApi.qrCards, { branchId }))[0]?.url).not.toBe(old?.url)

  // The request gets no answer: the dialog says so, and trying again makes no second code.
  const url = async () => (await api(page.request, floorApi.qrCards, { branchId }))[0]?.url
  const urlBefore = await url()
  await page.route('**/floor/tables/*/code', async (route) => {
    await route.fetch()
    await route.abort()
  })
  await page.getByRole('button', { name: 'New code' }).click()
  const asking = page.getByRole('dialog')
  await asking.getByRole('button', { name: 'New code' }).click()
  await expect(asking.getByRole('alert')).toContainText('No answer came')
  const made = await url()
  expect(made).not.toBe(urlBefore)
  await expectGoodPage(page)
  await page.unroute('**/floor/tables/*/code')
  await asking.getByRole('button', { name: 'Try again' }).click()
  await expect(asking).toBeHidden()
  expect(await url()).toBe(made)

  await page.goto('/waiter-sections')
  await page.getByRole('button', { name: 'Add section' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Section name').fill('Front')
  for (const name of ['1', '2', 'Window']) await dialog.getByRole('button', { name, exact: true }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await page.getByLabel('Front: Waiter').selectOption({ label: 'Huda' })
  await expect(page.locator('[data-table="1"]')).toContainText('Huda')
})

for (const lang of ['en', 'ar'] as const) {
  test(`floor screens are accessible and fit a phone (${lang})`, async ({ page }) => {
    if (lang === 'ar') await useArabic(page)
    const { branchId } = await signUp(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/floor')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByRole('textbox').first()).toBeVisible()
    await expectGoodPage(page)
    await api(page.request, floorApi.quickSetup, { body: { areas: [HALL, OUTSIDE] }, branchId })
    for (const size of [
      { width: 1366, height: 768 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size)
      for (const path of ['/floor', '/waiter-sections', '/print/table-cards']) {
        await page.goto(path)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        await expect(page.getByText(lang === 'en' ? 'Loading' : 'جارٍ التحميل')).toHaveCount(0)
        if (path === '/floor') await page.locator('[data-table="1"]').click()
        await expectGoodPage(page)
      }
    }
    expect(await page.evaluate(() => document.documentElement.dir)).toBe(lang === 'ar' ? 'rtl' : 'ltr')
  })
}

test('a card carries a second code for a guest on the Wi-Fi without internet', async ({ page }) => {
  const company = await signUp(page)
  const branchId = company.branchId
  await api(page.request, floorApi.quickSetup, {
    body: { areas: [{ name: 'Hall', count: 1, seats: 4 }] },
    branchId,
  })
  await api(page.request, guestOrderingApi.saveSettings, {
    body: {
      tableCheck: 'none',
      defaultMode: 'order',
      areaModes: {},
      callWaiter: true,
      venueUrl: 'http://192.168.1.10',
    },
    branchId,
  })
  const [card] = await api(page.request, floorApi.qrCards, { branchId })
  await page.goto('/print/table-cards')
  const second = page.locator('[data-venue-code] svg')
  const size = Number((await second.getAttribute('viewBox'))?.split(' ')[2])
  const read = decodeQr((await second.locator('path').getAttribute('d')) ?? '', size)
  expect(read).toBe(`http://192.168.1.10${new URL(card?.url ?? '').pathname}`)
  await expect(page.locator('[data-card]')).toContainText('No internet?')
  await expectGoodPage(page)
})

test('the room is drawn with walls and things, taken back, and traced over a drawing', async ({ page }) => {
  const { branchId } = await signUp(page)
  await api(page.request, floorApi.quickSetup, {
    body: { areas: [{ name: 'Hall', count: 2, seats: 4 }] },
    branchId,
  })
  const area = async () => (await api(page.request, floorApi.getPlan, { branchId })).areas[0]
  const things = async () => (await area())?.room.elements ?? []
  await page.goto('/floor')
  await page.getByRole('button', { name: 'Draw this shape' }).click()
  await expect.poll(async () => (await things()).length).toBeGreaterThan(5)
  await expect(page.getByTestId('room-outline')).toBeVisible()
  const drawn = (await things()).length

  await page.getByRole('group', { name: 'Put into the room' }).getByRole('button', { name: 'Plant' }).click()
  await expect.poll(async () => (await things()).length).toBe(drawn + 1)
  const added = async () => (await things()).at(-1)
  const plant = page.locator('[data-element="plant"]').last()
  await plant.focus()
  const start = await added()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Shift+ArrowDown')
  await page.keyboard.press('r')
  await expect
    .poll(added)
    .toMatchObject({ x: (start?.x ?? 0) + 10, height: (start?.height ?? 0) + 10, rotation: 15 })

  await page.keyboard.press('Control+d')
  await expect.poll(async () => (await things()).length).toBe(drawn + 2)
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await things()).length).toBe(drawn + 1)
  await page.getByRole('button', { name: 'Redo' }).click()
  await expect.poll(async () => (await things()).length).toBe(drawn + 2)
  await page.locator('[data-element="plant"]').last().focus()
  await page.keyboard.press('Delete')
  await expect.poll(async () => (await things()).length).toBe(drawn + 1)

  await page.getByLabel('Width (metres)').fill('20')
  await page.getByLabel('Width (metres)').press('Enter')
  await expect.poll(async () => (await area())?.room.width).toBe(2000)

  // A copy of a table is a real table, and taking the step back removes it.
  const count = async () => (await api(page.request, floorApi.getPlan, { branchId })).tables.length
  await page.locator('[data-table="1"]').click()
  await page.getByRole('button', { name: 'Copy table' }).click()
  await expect.poll(count).toBe(3)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(count).toBe(2)

  await page.getByLabel('Add a floor plan or photo').setInputFiles({
    name: 'plan.png',
    mimeType: 'image/png',
    buffer: await page.screenshot({ clip: { x: 0, y: 0, width: 400, height: 200 } }),
  })
  await expect.poll(async () => (await area())?.room.backdrop?.width).toBe(2000)
  await expect(page.locator('[data-element="backdrop"] img')).toBeVisible()
  await page.getByRole('button', { name: 'Remove the drawing' }).click()
  await expect.poll(async () => (await area())?.room.backdrop).toBeNull()
  await expectGoodPage(page)
})

test.describe('with a finger', () => {
  test.use({ hasTouch: true, viewport: { width: 1024, height: 900 } })

  test('a wall is moved and made longer on a touch screen, in Arabic, and the room is not mirrored', async ({
    page,
  }) => {
    await useArabic(page)
    const { branchId } = await signUp(page)
    await api(page.request, floorApi.quickSetup, {
      body: { areas: [{ name: 'Hall', count: 1, seats: 4 }] },
      branchId,
    })
    const [hall] = (await api(page.request, floorApi.getPlan, { branchId })).areas
    const wall = { id: crypto.randomUUID(), kind: 'wall' as const, x: 300, y: 200, width: 300, height: 40 }
    await api(page.request, floorApi.saveRoom, {
      params: { id: hall?.id ?? '' },
      body: {
        room: { width: 900, height: 600, elements: [{ ...wall, rotation: 0 }], backdrop: null },
        version: 0,
      },
      branchId,
    })
    const saved = async () =>
      (await api(page.request, floorApi.getPlan, { branchId })).areas[0]?.room.elements[0]
    await page.goto('/floor')
    const drawn = page.locator('[data-element="wall"]')
    await drawn.scrollIntoViewIfNeeded()
    const box = await drawn.boundingBox()
    const plan = await page.getByTestId('room-outline').boundingBox()
    if (!box || !plan) throw new Error('not drawn')
    // x is counted from the left edge of the room, in Arabic too.
    expect(box.x - plan.x).toBeLessThan(plan.width / 2)
    const touch = await page.context().newCDPSession(page)
    const drag = async (from: { x: number; y: number }, by: { x: number; y: number }) => {
      const point = (f: number) => [{ x: from.x + by.x * f, y: from.y + by.y * f }]
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(0) })
      for (const f of [0.25, 0.5, 0.75, 1]) {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(f) })
      }
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    await drag({ x: box.x + box.width / 2, y: box.y + box.height / 2 }, { x: 60, y: 60 })
    await expect.poll(async () => (await saved())?.y ?? 0).toBeGreaterThan(220)
    await expect.poll(async () => (await saved())?.x ?? 0).toBeGreaterThan(320)
    const handle = page.locator('[data-handle="تغيير الحجم"]')
    const grip = await handle.boundingBox()
    if (!grip) throw new Error('no handle')
    await drag({ x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 }, { x: 80, y: 0 })
    await expect.poll(async () => (await saved())?.width ?? 0).toBeGreaterThan(330)
    await expectGoodPage(page)
  })
})

test('photos of an area are added with words in both languages, and people need consent', async ({
  page,
}) => {
  const { branchId } = await signUp(page)
  await api(page.request, floorApi.quickSetup, {
    body: { areas: [{ name: 'Hall', count: 1, seats: 4 }] },
    branchId,
  })
  await page.goto('/floor')
  const photo = await page.screenshot({ clip: { x: 0, y: 0, width: 400, height: 300 } })
  await page
    .getByLabel('Add a photo: Photos of Hall')
    .setInputFiles({ name: 'hall.png', mimeType: 'image/png', buffer: photo })
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('What it shows, in English').fill('The hall by the windows')
  await dialog.getByLabel('What it shows, in Arabic').fill('الصالة بجانب النوافذ')
  await dialog.getByText('People on this photo can be recognised').click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByRole('alert')).toContainText('agreement')
  await dialog.getByText('Everybody who can be recognised agreed').click()
  await expectGoodPage(page)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByTestId('picture')).toHaveCount(1)
  await expect(page.getByRole('img', { name: 'The hall by the windows' })).toBeVisible()
  await page.getByRole('button', { name: 'Remove photo' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove photo' }).click()
  await expect(page.getByTestId('picture')).toHaveCount(0)
})

test('a table card says only what a phone can do, and a switch names the cards to print again', async ({
  page,
}) => {
  const { branchId } = await signUp(page)
  await api(page.request, floorApi.quickSetup, {
    body: { areas: [{ name: 'Hall', count: 2, seats: 4 }] },
    branchId,
  })
  await api(page.request, guestOrderingApi.saveSettings, {
    body: { tableCheck: 'none', defaultMode: 'pay', areaModes: {}, callWaiter: true },
    branchId,
  })
  await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' }, branchId })
  await page.addInitScript(() => {
    window.print = () => {}
  })
  await page.goto('/print/table-cards')
  const card = page.locator('[data-card]').first()
  await expect(card).toContainText('Scan to see the menu, order and pay')
  await page.getByRole('button', { name: /Print 2 cards/ }).click()
  await expect(page.getByText('no longer true')).toHaveCount(0)

  // Online payment is switched off: the printed cards now promise too much.
  await api(page.request, paymentsApi.saveGateway, { body: { provider: null }, branchId })
  await page.goto('/settings/guest-ordering')
  const warning = page.getByRole('region', { name: 'Table cards' })
  await expect(warning).toContainText('Print the cards of these tables again: 1, 2')
  await expect(warning).toContainText('Paying by phone is chosen, but online payment is off')
  await expectGoodPage(page)
  await page.goto('/money/till')
  await expect(page.getByRole('region', { name: 'Table cards' })).toContainText('1, 2')
  await page.goto('/print/table-cards')
  await expect(card).toContainText('Scan to see the menu and order')
  await expect(card).not.toContainText('and pay')
  await expect(card).toContainText('امسح الرمز لعرض القائمة والطلب')
})
