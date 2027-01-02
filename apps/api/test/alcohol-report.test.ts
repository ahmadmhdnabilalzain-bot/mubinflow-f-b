import { complianceApi, paymentsApi, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'
import { counterOrder } from './payments-fixture.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('the alcohol sales report', () => {
  it('lists what was sold, takes credit notes off, and is not for everybody', async () => {
    t.clock.set('2027-01-01T12:00:00+04:00')
    const company = await t.company({ emirate: 'AUH', alcoholLicensed: true })
    const menu = await seedMenu(t, company)
    const till = company.owner
    await till.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 0 } })
    const order = await counterOrder(
      till,
      [
        { menuItemId: menu.items.mojito as string, qty: 2_000 },
        { menuItemId: menu.items.latte as string, qty: 1_000 },
      ],
      { sawId: true },
    )
    const due = (await till.call(paymentsApi.check, { params: { id: order.checkId } })).cashDueFils
    const paid = await till.call(paymentsApi.pay, {
      params: { id: order.checkId },
      body: { paymentId: crypto.randomUUID(), method: 'cash', amountFils: due },
    })
    await t.drainEvents()
    const report = () =>
      till.call(complianceApi.alcoholReport, { query: { from: '2027-01-01', to: '2027-01-01' } })
    const sold = await report()
    expect(sold.sales).toMatchObject([{ qty: 2_000, credit: false }])
    expect(sold.sales[0]?.netFils).toBeGreaterThan(0)

    await till.call(taxApi.createCreditNote, {
      body: { invoiceId: paid.invoiceId as string, reason: 'Wrong table' },
    })
    await t.drainEvents()
    const after = await report()
    expect(after.sales.map((s) => s.qty).sort()).toEqual([-2_000, 2_000])
    expect(after.sales.reduce((sum, s) => sum + s.netFils, 0)).toBe(0)

    const waiter = await t.person(company, 'waiter')
    await expect(
      waiter.call(complianceApi.alcoholReport, { query: { from: '2027-01-01', to: '2027-01-01' } }),
    ).rejects.toMatchObject({ status: 403 })
  })
})
