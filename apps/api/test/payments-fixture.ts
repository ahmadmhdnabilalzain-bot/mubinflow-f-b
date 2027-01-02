import { identityApi, ledgerApi, type OrderLineRequest, orderingApi, paymentsApi } from '@mubinflow/contracts'
import { accountOf, webhookSecretOf } from '../src/modules/payments/application/account.ts'
import { testWebhook } from '../src/modules/payments/infrastructure/test-gateway.ts'
import { withSystem } from '../src/platform/db.ts'
import type { Client, TestApp, TestCompany } from './harness.ts'
import { idChecked } from './id-checked.ts'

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

/**
 * The money arrives from a page already past ours, such as a real company's own: the practice page would say that
 * the bill has changed and take nothing.
 */
export async function paidAtCompany(t: TestApp, company: TestCompany, paymentId: string): Promise<void> {
  const { accountId, secret, amountFils } = await t.as(company, async (ctx) => {
    const account = await accountOf(ctx, 'test')
    if (!account) throw new Error('No practice gateway')
    const session = await ctx.tx
      .updateTable('payments.testSession')
      .set({ state: 'paid' })
      .where('id', '=', paymentId)
      .returning('amountFils')
      .executeTakeFirstOrThrow()
    return {
      accountId: account.id,
      secret: (await webhookSecretOf(ctx, account)) ?? '',
      amountFils: session.amountFils,
    }
  })
  const message = testWebhook(secret, { ref: paymentId, state: 'paid', amountFils })
  const answer = await t.app.http.inject({
    method: 'POST',
    url: `/api/payments/webhooks/${accountId}`,
    headers: { 'content-type': 'application/json', ...message.headers },
    payload: message.body,
  })
  if (answer.statusCode !== 200) throw new Error(`The webhook answered ${answer.statusCode}`)
  await t.drainEvents()
}

export const giveTrn = (company: TestCompany) =>
  company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })

/** A counter order that went to the kitchen, ready to be paid. */
export async function counterOrder(who: Client, lines: OrderLineRequest[], { sawId = false } = {}) {
  const order = await who.call(orderingApi.openOrder, { body: { channel: 'counter' } })
  if (sawId) await idChecked(who, order.id)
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

/** What the practice payment company itself says it has sent back. */
export async function sentBack(t: TestApp, branchId: string): Promise<number> {
  const rows = await withSystem(t.app.services.db, (tx) =>
    tx.selectFrom('payments.testSession').select('refunds').where('branchId', '=', branchId).execute(),
  )
  return rows
    .flatMap((r) => Object.values(r.refunds as Record<string, number>))
    .reduce((sum, fils) => sum + fils, 0)
}

/** Makes the company silent, refusing, or forgetful of its answers. */
export const tellGateway = (
  t: TestApp,
  branchId: string,
  state: 'paid' | 'unreachable' | 'refuses' | 'drops',
) =>
  withSystem(t.app.services.db, (tx) =>
    tx.updateTable('payments.testSession').set({ state }).where('branchId', '=', branchId).execute(),
  )
