import { floorApi, guestOrderingApi, identityApi } from '@mubinflow/contracts'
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
  await expect(page.locator('[data-card="Window"]')).toContainText('Scan to see the menu, order and pay')
  await expect(page.locator('[data-card="Window"]')).toContainText('امسح الرمز')
  await page.getByLabel('Card size').selectOption('small')
  await expectGoodPage(page)
  await page.emulateMedia({ media: 'print' })
  await expect(page.getByRole('button', { name: /Print 18 cards/ })).toBeHidden()
  await expect(page.locator('[data-card]').first()).toBeVisible()
  await page.emulateMedia({ media: 'screen' })

  const old = cards[0]
  await page.goto('/floor')
  await page.locator('[data-table="1"]').click()
  await page.getByRole('button', { name: 'New code' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'New code' }).click()
  await expect(page.getByText('New code made').first()).toBeVisible()
  expect((await api(page.request, floorApi.qrCards, { branchId }))[0]?.url).not.toBe(old?.url)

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
