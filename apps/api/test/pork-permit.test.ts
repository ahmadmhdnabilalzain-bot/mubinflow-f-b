import { catalogApi, complianceApi, type ItemInput, orderingApi } from '@mubinflow/contracts'
import { porkStatus } from '@mubinflow/uae-rules'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { z } from 'zod'
import { setUpCompliance } from '../src/modules/compliance/index.ts'
import { createTestApp, type TestApp } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('pork in Dubai', () => {
  it('is never for a stand-alone restaurant, and needs the permit elsewhere', () => {
    const at = (insideHotel: boolean, venue: 'restaurant' | 'hotel_outlet' | 'bar', permit: boolean) =>
      porkStatus({ emirate: 'DXB', insideHotel, venueTypes: [venue] }, permit)
    expect(at(false, 'restaurant', true)).toBe('stand_alone')
    expect(at(true, 'hotel_outlet', false)).toBe('no_permit')
    expect(at(true, 'hotel_outlet', true)).toBe('allowed')
    expect(at(false, 'bar', false)).toBe('no_permit')
    expect(porkStatus({ emirate: 'AUH', insideHotel: false, venueTypes: ['restaurant'] }, false)).toBe(
      'allowed',
    )
  })

  it('cannot go on a live menu or a bill without the permit', async () => {
    t.clock.set('2027-01-01T12:00:00+04:00')
    const company = await t.company({ insideHotel: true, venueTypes: ['hotel_outlet'] })
    const seeded = await seedMenu(t, company)
    await t.drainEvents()
    await t.as(company, (ctx) => setUpCompliance(ctx, company.branchId, { pork: true }))
    const ham: z.input<typeof ItemInput> = {
      brandId: seeded.brandId,
      name: 'Ham',
      nameAr: 'لحم خنزير',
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
      containsPork: true,
      minAge: null,
      calories: null,
      prepMinutes: null,
      barcode: null,
      sku: null,
      notInBranches: [],
      groupIds: [],
      comboSteps: [],
    }
    const add = () =>
      company.owner.call(catalogApi.createItem, { body: { ...ham, sectionId: seeded.sectionId } })
    await expect(add()).rejects.toMatchObject({ code: 'publish_pork_no_permit' })
    // Off the menu it may be written down. It cannot be sold.
    const { id } = await company.owner.call(catalogApi.createItem, { body: ham })
    const { items } = await company.owner.call(complianceApi.overview)
    const permit = items.find((i) => i.ruleKey === 'pork_permit_dxb')
    await company.owner.call(complianceApi.addRecord, {
      params: { id: permit?.id ?? '' },
      body: { number: 'P-1', expiresOn: '2027-01-01' },
    })
    await company.owner.call(catalogApi.addToSection, {
      params: { id: seeded.sectionId },
      body: { itemIds: [id] },
    })
    const order = await company.owner.call(orderingApi.openOrder, {
      body: { channel: 'takeaway', tableIds: [] },
    })
    const sell = () =>
      company.owner.call(orderingApi.addLines, {
        params: { id: order.id },
        body: { lines: [{ menuItemId: id, qty: 1_000 }], send: false },
      })
    await sell()
    t.clock.set('2027-01-02T09:00:00+04:00')
    await expect(sell()).rejects.toMatchObject({ code: 'pork_no_permit' })
  })
})
