import * as contracts from '@mubinflow/contracts'
import { type Endpoint, identityApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { giveTrn } from '../../../test/payments-fixture.ts'
import { describeAction, describedApprovals } from './index.ts'

/** Whoever is asked on their phone to approve sees what will really happen (open fault: "AED 800.00" for 1.00). */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let cashier: Client
let manager: Client

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  await giveTrn(company)
  cashier = await t.person(company, 'cashier')
  manager = await t.person(company, 'manager')
})
afterAll(() => t.close())

/** Every kind of action a phone can be asked about: what askApproval accepts. */
const kinds = Object.entries(contracts)
  .filter(([name]) => name.endsWith('Api'))
  .flatMap(([, api]) => Object.values(api as Record<string, Endpoint>))
  .filter((e) => e.approval && e.method !== 'GET')

const askedAbout = async (permission: string, method: string, path: string, body: unknown) => {
  const { id } = await cashier.call(identityApi.askApproval, {
    body: { permission, branchId: company.branchId, action: { method: method as 'POST', path, body } },
  })
  return (await manager.call(identityApi.waitingApprovals)).find((r) => r.id === id)?.subject
}
const sold = async () => {
  const order = await cashier.call(orderingApi.openOrder, { body: { channel: 'counter' } })
  const full = await cashier.call(orderingApi.addLines, {
    params: { id: order.id },
    body: { lines: [{ menuItemId: menu.items.margherita, qty: 2_000 }], send: true },
  })
  return full
}

describe('what a manager is shown', () => {
  it('is described for every kind of action that can be approved from a phone', () => {
    const described = new Set(describedApprovals())
    expect(kinds.length).toBeGreaterThan(40)
    expect(kinds.map((e) => `${e.method} ${e.path}`).filter((key) => !described.has(key))).toEqual([])
  })

  it('shows both prices of a price change, the old and the new', async () => {
    const order = await sold()
    const line = order.lines[0]
    const subject = await askedAbout('ordering.change_price', 'PUT', `/ordering/lines/${line?.id}/price`, {
      unitPriceFils: 100,
      reason: 'Agreed',
    })
    expect(subject).toMatchObject({ name: '2× Margherita', fromFils: 4_500, toFils: 100 })
  })

  it('shows what a discount takes the bill from and to', async () => {
    const order = await sold()
    const subject = await askedAbout(
      'ordering.discount_large',
      'POST',
      `/ordering/orders/${order.id}/discounts`,
      {
        kind: 'percent',
        value: 5_000,
        reason: 'Late',
      },
    )
    expect(subject).toMatchObject({ fromFils: 9_000, toFils: 4_500 })
  })

  it('shows the invoice and the money of a refund, and the drawer amount', async () => {
    await cashier.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 10_000 } })
    const order = await sold()
    const check = order.checks[0]
    const paid = await cashier.call(paymentsApi.pay, {
      params: { id: check?.id ?? '' },
      body: { paymentId: crypto.randomUUID(), method: 'cash', amountFils: check?.totals.totalFils ?? 0 },
    })
    const invoice = paid.invoiceId ?? ''
    const refund = await askedAbout('payments.refund', 'POST', `/payments/invoices/${invoice}/refund`, {
      refundId: crypto.randomUUID(),
      reason: 'Cold',
    })
    expect(refund).toMatchObject({ amountFils: check?.totals.totalFils, name: expect.stringMatching(/\d/) })
    const drawer = await askedAbout('payments.drawer', 'POST', '/payments/drawer', {
      kind: 'pay_out',
      amountFils: 1_500,
      reason: 'Ice',
    })
    expect(drawer).toMatchObject({ amountFils: 1_500 })
  })

  it('asks the database about every kind without failing, also for things that are gone', async () => {
    const gone = crypto.randomUUID()
    // Any id-shaped value stands for "the id in the request"; ids that match nothing must simply show nothing.
    const body = new Proxy({} as Record<string, unknown>, {
      get: (_, key) =>
        typeof key !== 'string' ? undefined : /Id$/.test(key) ? gone : key === 'lines' ? [] : undefined,
    })
    await t.as(company, async (ctx) => {
      for (const endpoint of kinds) {
        const path = endpoint.path.replace(/:\w+/g, gone)
        const found = await describeAction(ctx, { method: endpoint.method as 'POST', path, body }).catch(
          (error: Error) => `${endpoint.method} ${endpoint.path}: ${error.message}`,
        )
        expect(typeof found, String(found)).not.toBe('string')
      }
    })
  })
})
