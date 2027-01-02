import { identityApi, ledgerApi, type OrderLineRequest, orderingApi, paymentsApi } from '@mubinflow/contracts'
import type { Client, TestApp, TestCompany } from './harness.ts'

/** Helpers for tests of modules that take money. */

/** Switches on the built-in practice gateway. */
export const useTestGateway = (company: TestCompany) =>
  company.owner.call(paymentsApi.saveGateway, { body: { provider: 'test' } })

/** What the guest does on the practice payment page. Returns where the page sends them back to. */
export async function payOnline(
  t: TestApp,
  payUrl: string,
  action: 'pay' | 'decline' = 'pay',
): Promise<string> {
  const response = await t.app.http.inject({
    method: 'POST',
    url: new URL(payUrl).pathname,
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    payload: `action=${action}`,
  })
  if (response.statusCode !== 303) throw new Error(`The payment page answered ${response.statusCode}`)
  return String(response.headers.location)
}

export const giveTrn = (company: TestCompany) =>
  company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })

/** A counter order that went to the kitchen, ready to be paid. */
export async function counterOrder(who: Client, lines: OrderLineRequest[]) {
  const order = await who.call(orderingApi.openOrder, { body: { channel: 'counter' } })
  // The cashier saw an ID: a drink for grown-ups may be among them.
  await who.call(orderingApi.idCheck, {
    params: { id: order.id },
    body: { kind: 'alcohol', outcome: 'passed', document: 'emirates_id' },
  })
  const full = await who.call(orderingApi.addLines, { params: { id: order.id }, body: { lines, send: true } })
  const check = full.checks[0]
  if (!check) throw new Error('The order has no check')
  return { order: full, checkId: check.id, totalFils: check.totals.totalFils }
}

/** Every account with a balance, in fils, debit positive. */
export async function books(company: TestCompany, date: string): Promise<Record<string, number>> {
  const { trialBalance } = await company.owner.call(ledgerApi.statements, { query: { from: date, to: date } })
  return Object.fromEntries(
    trialBalance.filter((a) => a.debitFils !== a.creditFils).map((a) => [a.name, a.debitFils - a.creditFils]),
  )
}
