import { peopleApi, purchasingApi, stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

it('keeps alcohol out of the hands of staff under 21 in Abu Dhabi, and only there', async () => {
  for (const emirate of ['AUH', 'DXB'] as const) {
    const company = await t.company({ emirate })
    const gin = newId()
    await company.owner.call(stockApi.saveIngredient, {
      params: { id: gin },
      body: { name: 'Gin', category: 'alcohol', baseUnit: 'ml' } as never,
    })
    const keeper = await t.person(company, 'store_keeper')
    await company.owner.call(peopleApi.saveStaff, {
      params: { id: newId() },
      body: {
        name: 'Young',
        job: 'store_keeper',
        homeBranchId: company.branchId,
        branchIds: [company.branchId],
        startDate: '2026-06-01',
        birthDate: '2007-01-01',
        userId: keeper.userId,
      },
    })
    const supplierId = newId()
    await company.owner.call(purchasingApi.saveSupplier, {
      params: { id: supplierId },
      body: { name: 'Cellar', termsDays: 0 },
    })
    const delivery = {
      supplierId,
      lines: [{ ingredientId: gin, packName: 'Bottle', packQty: 700_000, packs: 1_000, priceFils: 5_000 }],
    }
    const waste = { kind: 'waste' as const, ingredientId: gin, qty: 100_000, reason: 'dropped' as const }
    if (emirate === 'DXB') {
      await keeper.call(purchasingApi.receive, { body: delivery })
      await keeper.call(stockApi.recordUsage, { body: waste as never })
      continue
    }
    await expect(keeper.call(purchasingApi.receive, { body: delivery })).rejects.toMatchObject({
      code: 'alcohol_handler_age',
    })
    await company.owner.call(purchasingApi.receive, { body: delivery })
    await expect(keeper.call(stockApi.recordUsage, { body: waste as never })).rejects.toMatchObject({
      code: 'alcohol_handler_age',
    })
    // Carrying bottles from one room to another is handling them too.
    const [from] = await company.owner.call(stockApi.places)
    const cellar = newId()
    await company.owner.call(stockApi.savePlace, {
      params: { id: cellar },
      body: { name: 'Cellar' } as never,
    })
    await expect(
      keeper.call(stockApi.movePlace, {
        body: { ingredientId: gin, fromPlaceId: from?.id ?? '', toPlaceId: cellar, qty: 1_000 },
      }),
    ).rejects.toMatchObject({ code: 'alcohol_handler_age' })
  }
})
