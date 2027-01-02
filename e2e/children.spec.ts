import { catalogApi, floorApi, orderingApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

test('a dish for children is on their picture menu and reaches the kitchen first', async ({
  page,
  browser,
}) => {
  const company = await signUp(page)
  const { branchId } = company
  const { menu, tables } = await stockVenue(company)

  await page.goto(`/menu/items/${menu.items.margherita}`)
  await page.getByRole('switch', { name: 'A children’s dish' }).click()
  await page.getByRole('button', { name: 'Save item' }).click()
  await expect(page.getByText('Saved').first()).toBeVisible()
  const item = await api(page.request, catalogApi.getItem, { params: { id: menu.items.margherita } })
  expect(item.forChildren).toBe(true)

  const cards = await api(page.request, floorApi.qrCards, { branchId })
  const url = cards.find((c) => c.tableId === tables.T1)?.url ?? ''
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const guest = await phone.newPage()
  await guest.goto(new URL(url).pathname)
  await guest.getByRole('button', { name: 'Children’s menu' }).click()
  await expect(guest.getByRole('button', { name: /Margherita/ })).toBeVisible()
  await expect(guest.getByRole('button', { name: /^Latte/ })).toHaveCount(0)
  await expectGoodPage(guest)
  await guest.getByRole('button', { name: 'The whole menu' }).click()
  await expect(guest.getByRole('button', { name: /^Latte/ })).toBeVisible()
  await phone.close()

  const order = await api(page.request, orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T2] },
    branchId,
  })
  await api(page.request, orderingApi.addLines, {
    params: { id: order.id },
    body: { send: true, holdCourses: [], lines: [{ menuItemId: menu.items.margherita, qty: 1_000 }] },
    branchId,
  })
  await page.goto('/pos/kitchen')
  await expect(page.getByRole('article')).toContainText('Children first')
  await expectGoodPage(page)

  await useArabic(page)
  await page.reload()
  await expect(page.getByRole('article')).toContainText('الأطفال أولًا')
  await expectGoodPage(page)
})
