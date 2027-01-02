import { insightsApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'
import { counterOrder, giveTrn } from './payments-fixture.ts'

// Cash is rounded to the coin. An accountant adding a report's columns must still arrive at its total.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('the sales report with cash rounding', () => {
  it('shows the rounding, so the money columns add up to the total', async () => {
    const company = await t.company()
    const menu = await seedMenu(t, company)
    await giveTrn(company)
    const till = company.owner
    await till.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 0 } })
    const { order, checkId } = await counterOrder(till, [{ menuItemId: menu.items.latte, qty: 1_000 }])
    // Three per cent off leaves an amount no coin can pay.
    await till.call(orderingApi.addDiscount, {
      params: { id: order.id },
      body: { kind: 'percent', value: 300, reason: 'Offer' },
    })
    const due = (await till.call(paymentsApi.check, { params: { id: checkId } })).cashDueFils
    await till.call(paymentsApi.pay, {
      params: { id: checkId },
      body: { paymentId: newId(), method: 'cash', amountFils: due },
    })
    await t.drainEvents()

    for (const report of ['days', 'channels'] as const) {
      const r = await till.call(insightsApi.report, {
        params: { report },
        query: { from: '2027-01-01', to: '2027-01-01' },
      })
      expect(r.columns.map((c) => c.key)).toContain('rounding')
      for (const values of [...r.rows.map((x) => x.values), r.totals]) {
        const at = (key: string) => Number(values[r.columns.findIndex((c) => c.key === key)] ?? 0)
        expect(at('net') + at('service') + at('fee') + at('vat') + at('rounding')).toBe(at('total'))
        expect(at('rounding')).not.toBe(0)
      }
    }
  })
})
