import { energyApi as api, purchasingApi as buy, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

/** A month's electricity bill against what was sold, and what runs while the doors are locked. */
let t: TestApp
let company: TestCompany
let utilityBill: string
const id = () => crypto.randomUUID()
const board = () => company.owner.call(api.board)
const read = (valueMilli: number, moment: 'closing' | 'opening') =>
  company.owner.call(api.readMeter, {
    params: { id: id() },
    body: { utility: 'electricity', valueMilli, moment },
  })

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  await giveTrn(company)
  const menu = await seedMenu(t, company)
  await company.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 10_000 } })
  const order = await counterOrder(company.owner, [{ menuItemId: menu.items.margherita, qty: 2_000 }])
  const check = await company.owner.call(paymentsApi.check, { params: { id: order.checkId } })
  await company.owner.call(paymentsApi.pay, {
    params: { id: order.checkId },
    body: { paymentId: id(), method: 'cash', amountFils: check.cashDueFils },
  })
  const supplier = id()
  await company.owner.call(buy.saveSupplier, { params: { id: supplier }, body: { name: 'DEWA' } })
  utilityBill = (
    await company.owner.call(buy.postBill, {
      body: {
        supplierId: supplier,
        number: 'E1',
        date: '2027-01-01',
        lines: [{ account: 'utilities', description: 'Electricity', netFils: 310_000, vatFils: 0 }],
      },
    })
  ).id
  await t.drainEvents()
})
afterAll(() => t.close())

describe('energy against sales', () => {
  it('offers the bill entered in purchasing, and takes it in once', async () => {
    expect((await board()).waiting).toMatchObject([{ supplierName: 'DEWA', costFils: 310_000 }])
    const body = {
      utility: 'electricity' as const,
      from: '2027-01-01',
      to: '2027-01-31',
      unitsMilli: 3_100_000,
      costFils: 310_000,
      purchasingBillId: utilityBill,
    }
    await company.owner.call(api.saveBill, { params: { id: id() }, body })
    await expect(company.owner.call(api.saveBill, { params: { id: id() }, body })).rejects.toMatchObject({
      code: 'energy_bill_twice',
    })
    const found = await board()
    expect(found.waiting).toEqual([])
    const [electricity] = found.utilities
    expect(electricity).toMatchObject({ perDayFils: 10_000, nights: 0, closedPerDayFils: null })
    expect(electricity?.shareOfSalesBp).toBeGreaterThan(0)
    expect(electricity?.hours.reduce((s, h) => s + h.salesFils, 0)).toBeGreaterThan(0)
  })

  it('measures a night from the meter read at lock-up and again at opening', async () => {
    await read(1_000_000, 'closing')
    t.clock.advance({ hours: 8 })
    await read(1_040_000, 'opening')
    const [electricity] = (await board()).utilities
    // 40 units at AED 1 each in 8 hours.
    expect(electricity).toMatchObject({ nights: 1, closedPerDayFils: 4_000, closedShareBp: 4_000 })
    expect(electricity?.hours.filter((h) => h.closed)).toHaveLength(8)
  })

  it('lets a cashier read the meter and see no money, and keeps others out', async () => {
    const cashier = await t.person(company, 'cashier')
    await cashier.call(api.readMeter, {
      params: { id: id() },
      body: { utility: 'water', valueMilli: 5_000, moment: 'closing' },
    })
    const seen = await cashier.call(api.board)
    expect(seen).toMatchObject({ utilities: [], waiting: [] })
    expect(seen.readings[0]).toMatchObject({ utility: 'water' })
    await expect(
      cashier.call(api.saveBill, {
        params: { id: id() },
        body: { utility: 'water', from: '2027-01-01', to: '2027-01-31', unitsMilli: 1, costFils: 1 },
      }),
    ).rejects.toMatchObject({ code: 'forbidden' })
    const waiter = await t.person(company, 'waiter')
    await expect(waiter.call(api.board)).rejects.toMatchObject({ code: 'forbidden' })
    const other = await t.company()
    expect(await other.owner.call(api.board)).toMatchObject({ utilities: [], waiting: [], readings: [] })
  })
})
