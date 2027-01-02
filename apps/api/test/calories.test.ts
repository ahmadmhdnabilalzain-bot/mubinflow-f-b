import { catalogApi, type ItemInput, identityApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { z } from 'zod'
import { createTestApp, type TestApp } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('calories in Abu Dhabi', () => {
  it('are not asked of a new outlet, and their method is kept and asked for', async () => {
    t.clock.set('2027-07-01T12:00:00+04:00')
    const company = await t.company({ emirate: 'AUH' })
    const seeded = await seedMenu(t, company)
    await t.drainEvents()
    const branch = (await company.owner.call(identityApi.me)).branches[0]
    const opened = (openedOn: string) =>
      company.owner.call(identityApi.updateBranch, {
        params: { id: company.branchId },
        body: { ...(branch as NonNullable<typeof branch>), openedOn },
      })
    const dish: z.input<typeof ItemInput> = {
      brandId: seeded.brandId,
      name: 'Soup',
      nameAr: 'شوربة',
      type: 'food',
      soldBy: 'portion',
      priceFils: 3_000,
      vatCategory: 'S',
      prepArea: 'kitchen',
      picture: null,
      allergens: [],
      allergensConfirmed: true,
      diets: [],
      tags: [],
      containsAlcohol: false,
      containsPork: false,
      minAge: null,
      calories: null,
      prepMinutes: null,
      barcode: null,
      sku: null,
      notInBranches: [],
      groupIds: [],
      comboSteps: [],
    }
    const add = (values: object) =>
      company.owner.call(catalogApi.createItem, {
        body: { ...dish, ...values, sectionId: seeded.sectionId },
      })
    await expect(add({})).rejects.toMatchObject({ code: 'publish_missing_calories' })
    await opened('2027-05-01')
    await add({})
    const { id } = await add({ name: 'Stew', nameAr: 'يخنة', calories: 400, calorieMethod: 'sehhi' })
    expect((await company.owner.call(catalogApi.getItem, { params: { id } })).calorieMethod).toBe('sehhi')
    // Six months on, calories are asked again, and how they were worked out.
    await opened('2026-01-01')
    const plain = await add({ name: 'Broth', nameAr: 'مرق', calories: 90 })
    const problems = await company.owner.call(catalogApi.checkMenu, { params: { id: seeded.menuId } })
    expect(problems.filter((p) => p.code === 'missing_calorie_method').map((p) => p.id)).toContain(plain.id)
  })
})
