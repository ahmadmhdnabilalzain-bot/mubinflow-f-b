import { catalogApi, complianceApi, orderingApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

test('the oil is counted by what was fried, and the change is shown to the kitchen', async ({ page }) => {
  const company = await signUp(page)
  const { branchId } = company
  const { menu, tables } = await stockVenue(company)
  const { id: _, ...item } = await api(page.request, catalogApi.getItem, {
    params: { id: menu.items.latte },
  })
  await api(page.request, catalogApi.updateItem, {
    params: { id: menu.items.latte },
    body: { ...item, prepArea: 'fryer' } as never,
  })
  await api(page.request, complianceApi.saveEquipment, {
    params: { id: crypto.randomUUID() },
    body: { kind: 'fryer', name: 'Fryer 1' },
    branchId,
  })

  await page.goto('/safety')
  const fryer = page.getByRole('listitem', { name: 'Fryer 1' })
  await fryer.getByRole('button', { name: 'When to change' }).click()
  await page.getByLabel('Change after this many baskets').fill('2')
  await page.getByRole('button', { name: 'Keep' }).click()
  await fryer.getByRole('button', { name: 'Oil changed' }).click()
  await expect(fryer).toContainText(/0\sof\s2\sbaskets/)
  await expectGoodPage(page)

  const order = await api(page.request, orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T1] },
    branchId,
  })
  await api(page.request, orderingApi.addLines, {
    params: { id: order.id },
    body: { send: true, holdCourses: [], lines: [{ menuItemId: menu.items.latte, qty: 2_000 }] },
    branchId,
  })
  await page.goto('/pos/kitchen')
  await expect(page.getByRole('status').filter({ hasText: 'Change the frying oil: Fryer 1' })).toBeVisible()
  await expectGoodPage(page)
  await page.getByRole('link', { name: 'Open' }).click()
  await expect(fryer).toContainText('Change the oil now')
  await fryer.getByRole('button', { name: 'Check the oil' }).click()
  await expect(page.getByRole('dialog')).toContainText('Fryer 1')
  await page.keyboard.press('Escape')

  await page.setViewportSize({ width: 390, height: 844 })
  await useArabic(page)
  await page.reload()
  await expect(page.getByRole('region', { name: 'زيت القلي' })).toBeVisible()
  await expectGoodPage(page)
})
