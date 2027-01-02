import { catalogApi, identityApi, purchasingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { type SeededMenu, seedMenu } from './menu-fixture.ts'

/** A restaurant that writes in Arabic is never made to invent an English name to save its own things. */
let t: TestApp
let company: TestCompany
let menu: SeededMenu

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
})
afterAll(() => t.close())

const dish = async (names: { name?: string; nameAr?: string }) => {
  const { id: _, ...item } = await company.owner.call(catalogApi.getItem, {
    params: { id: menu.items.latte },
  })
  return { ...item, name: undefined, nameAr: undefined, sku: null, barcode: null, ...names } as never
}

describe('an Arabic name alone', () => {
  it('saves a dish, and shows the Arabic wherever the name goes', async () => {
    const { id } = await company.owner.call(catalogApi.createItem, {
      body: await dish({ nameAr: 'لاتيه زعفران' }),
    })
    const saved = await company.owner.call(catalogApi.getItem, { params: { id } })
    expect(saved).toMatchObject({ name: 'لاتيه زعفران', nameAr: 'لاتيه زعفران' })
  })

  it('still wants a name in one of the two', async () => {
    await expect(
      company.owner.call(catalogApi.createItem, { body: await dish({ name: ' ', nameAr: '  ' }) }),
    ).rejects.toThrow()
  })

  it('reads the same from a sheet, and keeps the English name a supplier already has', async () => {
    const brandId = (await company.owner.call(catalogApi.getItem, { params: { id: menu.items.latte } }))
      .brandId
    const read = await company.owner.call(catalogApi.importItems, {
      body: { brandId, menuId: null, apply: true, rows: [{ nameAr: 'كنافة', price: '20' }] },
    })
    expect(read.rows[0]).toMatchObject({ action: 'create', problems: [] })
    await company.owner.call(purchasingApi.saveSupplier, {
      params: { id: crypto.randomUUID() },
      body: { name: 'Delta Dairy', nameAr: 'ألبان الدلتا' },
    })
    await company.owner.call(purchasingApi.importSuppliers, {
      body: { rows: [{ nameAr: 'ألبان الدلتا', phone: '042000000' } as never] },
    })
    const suppliers = await company.owner.call(purchasingApi.suppliers)
    expect(suppliers.filter((s) => s.nameAr === 'ألبان الدلتا')).toMatchObject([
      { name: 'Delta Dairy', phone: '042000000' },
    ])
  })

  it('saves a supplier and a branch', async () => {
    const id = crypto.randomUUID()
    const supplier = await company.owner.call(purchasingApi.saveSupplier, {
      params: { id },
      body: { nameAr: 'مورد الخليج' },
    })
    expect(supplier.name).toBe('مورد الخليج')
    const branch = await company.owner.call(identityApi.createBranch, {
      body: { nameAr: 'فرع المرسى', emirate: 'DXB', venueTypes: ['cafe'] } as never,
    })
    expect(branch).toMatchObject({ name: 'فرع المرسى', nameAr: 'فرع المرسى' })
  })
})
