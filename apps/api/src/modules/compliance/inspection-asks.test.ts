/** What an inspector asks for at the counter is all in inspection mode, without hunting through other pages. */
import { complianceApi, identityApi, paymentsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

let t: TestApp
let c: TestCompany
beforeAll(async () => {
  t = await createTestApp()
  t.clock.set('2027-01-05T10:00:00+04:00')
  c = await t.company({ emirate: 'AUH', alcoholLicensed: true })
})
afterAll(() => t.close())

const pack = () => c.owner.call(complianceApi.inspection, { query: { from: '2026-12-07', to: '2027-01-05' } })

describe('inspection mode', () => {
  it('holds the firms’ visits, illness, the plan, waste, dishes, invoices and the drink stock', async () => {
    const menu = await seedMenu(t, c)
    await giveTrn(c)
    await c.owner.call(complianceApi.addContractorVisit, {
      body: { kind: 'pest', contractor: 'SafeHome Pest', visitedOn: '2027-01-02' },
    })
    await c.owner.call(complianceApi.addIllness, {
      body: { person: 'Ravi', symptoms: 'Fever', reportedOn: '2027-01-03', action: 'excluded' },
    })
    await c.owner.call(complianceApi.startHaccp, { body: { language: 'en' } })
    await c.owner.call(paymentsApi.openShift, { body: { drawer: 'Till', floatFils: 0 } })
    const order = await counterOrder(c.owner, [{ menuItemId: menu.items.latte, qty: 1_000 }])
    await c.owner.call(paymentsApi.pay, {
      params: { id: order.checkId },
      body: { paymentId: newId(), method: 'cash', amountFils: order.totalFils },
    })
    await t.drainEvents()

    const got = await pack()
    expect(got.firms).toMatchObject([{ contractor: 'SafeHome Pest', kind: 'pest' }])
    expect(got.illnesses).toMatchObject([{ person: 'Ravi', action: 'excluded' }])
    expect(got.haccp.steps.length).toBeGreaterThan(0)
    expect(got.waste.totals).toEqual([])
    expect(got.suppliers).toEqual([])
    const margherita = got.dishes.find((d) => d.name === 'Margherita')
    expect(margherita?.allergens).toContain('milk')
    expect(got.invoices).toMatchObject([{ totalFils: order.totalFils }])
    expect(got.alcohol).not.toBeNull()
  })

  it('leaves out what the person may not see', async () => {
    const manager = await t.person(c, 'manager')
    await c.owner.call(identityApi.updateCompany, {
      body: { name: 'Palm', legalName: 'Palm LLC', trn: '100000000000003', language: 'en' },
    })
    const cashier = await t.person(c, 'cashier')
    await expect(
      cashier.call(complianceApi.inspection, { query: { from: '2027-01-01', to: '2027-01-05' } }),
    ).rejects.toMatchObject({
      code: 'forbidden',
    })
    const got = await manager.call(complianceApi.inspection, {
      query: { from: '2027-01-01', to: '2027-01-05' },
    })
    expect(got.dishes.length).toBeGreaterThan(0)
  })
})
