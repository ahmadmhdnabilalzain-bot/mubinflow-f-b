import { purchasingApi, stockApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { useAWeekAgo } from './support/venue.ts'

test('a cook looks at what to take out for tomorrow and ticks it off', async ({ page }) => {
  const company = await signUp(page)
  const { branchId } = company
  const prawns = crypto.randomUUID()
  await api(page.request, stockApi.saveIngredient, {
    params: { id: prawns },
    body: { name: 'Prawns', nameAr: 'روبيان', category: 'seafood', baseUnit: 'g', storage: 'frozen' },
  })
  const supplier = crypto.randomUUID()
  await api(page.request, purchasingApi.saveSupplier, {
    params: { id: supplier },
    body: { name: 'Gulf Fish' },
  })
  await api(page.request, purchasingApi.receive, {
    branchId,
    body: {
      supplierId: supplier,
      lines: [
        {
          ingredientId: prawns,
          packName: 'Box 10 kg',
          packQty: 10_000_000,
          priceFils: 20_000,
          packs: 1_000,
          temperatureTenthC: -190,
          expiresOn: '2099-06-01',
          batchCode: 'F1',
        },
      ],
    },
  })
  await api(page.request, stockApi.recordUsage, {
    branchId,
    body: { kind: 'staff_meal', ingredientId: prawns, qty: 2_000_000, sendingKey: crypto.randomUUID() },
  })

  await useAWeekAgo(company, prawns)
  await page.goto('/pos/prep-plan')
  await page.getByRole('button', { name: 'Tomorrow' }).click()
  const line = page.getByRole('listitem', { name: 'Prawns' })
  await expect(page.getByRole('region', { name: 'Take out of the freezer' })).toContainText('Prawns')
  await line.getByRole('button', { name: 'Done: Prawns' }).click()
  await expect(line).toContainText('Done by Huda')
  await expectGoodPage(page)

  await page.setViewportSize({ width: 390, height: 844 })
  await expectGoodPage(page)
  await useArabic(page)
  await page.reload()
  await expect(page.getByRole('listitem', { name: 'روبيان' })).toBeVisible()
  await expectGoodPage(page)
})
