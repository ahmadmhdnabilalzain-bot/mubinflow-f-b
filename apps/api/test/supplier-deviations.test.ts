import { purchasingApi as api, complianceApi, stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

async function setUp(emirate: 'DXB' | 'AUH', licenceExpiresOn: string | null) {
  const c = await t.company({ emirate })
  await t.drainEvents()
  const supplierId = newId()
  await c.owner.call(api.saveSupplier, {
    params: { id: supplierId },
    body: { name: 'Emirates Poultry', termsDays: 15, licenceExpiresOn },
  })
  const chicken = newId()
  await c.owner.call(stockApi.saveIngredient, {
    params: { id: chicken },
    body: { name: 'Chicken', category: 'poultry', baseUnit: 'g', storage: 'chilled' },
  })
  return { c, supplierId, chicken }
}
const pack = { packName: 'Box 10 kg', packQty: 10_000_000, priceFils: 18_000 }
const deliveries = async (c: TestCompany) => {
  await t.drainEvents()
  const day = t.clock.now().toISOString().slice(0, 10)
  return (await c.owner.call(complianceApi.records, { query: { from: day, to: day, kind: 'delivery' } }))
    .entries
}

describe('refused and doubtful goods', () => {
  it('are food safety records, once each', async () => {
    const { c, supplierId, chicken } = await setUp('DXB', null)
    const line = { ingredientId: chicken, ...pack, batchCode: 'L1', expiresOn: '2027-03-01' }
    await c.owner.call(api.receive, {
      body: {
        supplierId,
        note: 'Van broke down, checked every piece',
        lines: [
          { ...line, packs: 1_000, temperatureTenthC: 80 },
          { ...line, packs: 0, refusedPacks: 1_000, refuseReason: 'Torn bags' },
        ],
      },
    })
    const records = await deliveries(c)
    expect(records.map((r) => [r.problem, r.correctiveAction]).sort()).toEqual([
      ['refused', 'Torn bags'],
      ['too_warm', 'Van broke down, checked every piece'],
    ])
    expect(records.every((r) => r.result === 'fail' && r.subject === 'Chicken: Emirates Poultry')).toBe(true)
  })
})

describe('a supplier whose licence has run out', () => {
  const lapsed = '2020-01-01'

  it('blocks orders and deliveries in Dubai until an approver says why', async () => {
    const { c, supplierId, chicken } = await setUp('DXB', lapsed)
    const lines = [{ ingredientId: chicken, ...pack, packs: 1_000 }]
    await expect(c.owner.call(api.createOrder, { body: { supplierId, lines } })).rejects.toMatchObject({
      code: 'supplier_licence_lapsed',
    })
    const keeper = await t.person(c, 'store_keeper')
    const order = await keeper.call(api.createOrder, { body: { supplierId, lines } })
    expect(order.status).toBe('awaiting_approval')
    const allowed = await c.owner.call(api.createOrder, {
      body: { supplierId, lines, licenceOverride: 'Renewal receipt seen' },
    })
    expect(allowed.status).toBe('approved')

    const take = {
      ingredientId: chicken,
      ...pack,
      packs: 1_000,
      temperatureTenthC: 30,
      expiresOn: '2027-03-01',
    }
    await expect(
      keeper.call(api.receive, { body: { supplierId, lines: [take], licenceOverride: 'Please' } }),
    ).rejects.toMatchObject({ code: 'supplier_licence_lapsed' })
    await c.owner.call(api.receive, {
      body: { supplierId, lines: [take], licenceOverride: 'Renewal receipt seen' },
    })
    expect(await deliveries(c)).toMatchObject([
      { problem: 'supplier_licence', correctiveAction: 'Renewal receipt seen' },
    ])
    // Sending everything back needs nobody's leave.
    await keeper.call(api.receive, {
      body: { supplierId, lines: [{ ...take, packs: 0, refusedPacks: 1_000, refuseReason: 'No licence' }] },
    })
  })

  it('only warns elsewhere, and is still written down', async () => {
    const { c, supplierId, chicken } = await setUp('AUH', lapsed)
    const take = {
      ingredientId: chicken,
      ...pack,
      packs: 1_000,
      temperatureTenthC: 30,
      expiresOn: '2027-03-01',
    }
    await c.owner.call(api.receive, { body: { supplierId, lines: [take] } })
    expect(await deliveries(c)).toMatchObject([{ problem: 'supplier_licence' }])
  })
})

describe('packaging', () => {
  it('is warned about when a bag is too thin, and not when it is thick enough', async () => {
    const { c } = await setUp('DXB', null)
    const bag = async (name: string, thicknessMicrons: number | null) => {
      const id = newId()
      await c.owner.call(stockApi.saveIngredient, {
        params: { id },
        body: { name, category: 'packaging', baseUnit: 'pc', plasticItem: 'paper_bag', thicknessMicrons },
      })
      return id
    }
    const thin = await bag('Thin paper bag', 40)
    await bag('Thick paper bag', 80)
    const unknown = await bag('Paper bag', null)
    const { banned } = await c.owner.call(api.ingredients)
    expect(banned.map((b) => [b.ingredientId, b.underMicrons, b.thicknessUnknown]).sort()).toEqual(
      [
        [thin, 57, false],
        [unknown, 57, true],
      ].sort(),
    )
  })
})

describe('a supplier the venue has not approved', () => {
  const orderOf = (supplierId: string, ingredientId: string, extra: object = {}) => ({
    body: { supplierId, lines: [{ ingredientId, ...pack, packs: 1_000 }], ...extra },
  })
  const approval = (c: TestCompany, id: string, value: 'approved' | 'pending' | 'suspended') =>
    c.owner.call(api.saveSupplier, {
      params: { id },
      body: { name: 'Emirates Poultry', approval: value },
    })

  it('waits for an approver’s reason in Dubai, and a suspended one everywhere', async () => {
    const dubai = await setUp('DXB', null)
    const abudhabi = await setUp('AUH', null)
    await approval(dubai.c, dubai.supplierId, 'pending')
    await approval(abudhabi.c, abudhabi.supplierId, 'pending')
    await expect(
      dubai.c.owner.call(api.createOrder, orderOf(dubai.supplierId, dubai.chicken)),
    ).rejects.toMatchObject({ code: 'supplier_not_approved' })
    const allowed = await dubai.c.owner.call(
      api.createOrder,
      orderOf(dubai.supplierId, dubai.chicken, { licenceOverride: 'Audit booked' }),
    )
    expect(allowed.status).toBe('approved')
    const elsewhere = await abudhabi.c.owner.call(
      api.createOrder,
      orderOf(abudhabi.supplierId, abudhabi.chicken),
    )
    expect(elsewhere.status).toBe('approved')

    await approval(abudhabi.c, abudhabi.supplierId, 'suspended')
    const take = { ingredientId: abudhabi.chicken, ...pack, packs: 1_000, temperatureTenthC: 30 }
    await expect(
      abudhabi.c.owner.call(api.receive, {
        body: { supplierId: abudhabi.supplierId, lines: [{ ...take, expiresOn: '2027-03-01' }] },
      }),
    ).rejects.toMatchObject({ code: 'supplier_not_approved' })
    // Saving the supplier again without saying keeps them suspended.
    await abudhabi.c.owner.call(api.saveSupplier, {
      params: { id: abudhabi.supplierId },
      body: { name: 'Emirates Poultry', termsDays: 7 },
    })
    const [kept] = await abudhabi.c.owner.call(api.suppliers)
    expect(kept?.approval).toBe('suspended')
  })
})
