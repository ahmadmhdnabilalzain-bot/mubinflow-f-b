import { orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import {
  books,
  counterOrder,
  giveTrn,
  paidAtCompany,
  payOnline,
  useTestGateway,
} from '../../../test/payments-fixture.ts'
import { applyPayment } from '../ordering/index.ts'
import { accountOf, webhookSecretOf } from './application/account.ts'
import { checkBack } from './application/online.ts'
import { type OnlinePaymentRequest, onlinePayment, startOnlinePayment } from './index.ts'
import { testWebhook } from './infrastructure/test-gateway.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
const TODAY = '2027-01-01'

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

// Every test has its own restaurant, so the books it checks are its own.
beforeEach(async () => {
  company = await t.company()
  menu = await seedMenu(t, company)
  await giveTrn(company)
  await useTestGateway(company)
})

const order = (items: ('margherita' | 'latte' | 'mojito')[] = ['margherita']) =>
  counterOrder(
    company.owner,
    items.map((item) => ({ menuItemId: menu.items[item], qty: 1_000 })),
  )

const start = (checkId: string, amountFils: number, extra: Partial<OnlinePaymentRequest> = {}) =>
  t.as(company, (ctx) =>
    startOnlinePayment(ctx, {
      purpose: 'check',
      checkId,
      amountFils,
      tipFils: 0,
      returnPath: '/t/back',
      language: 'en',
      ...extra,
    }),
  )
const status = (paymentId: string) => t.as(company, (ctx) => onlinePayment(ctx, paymentId))
const recorded = () =>
  t.as(company, (ctx) => ctx.tx.selectFrom('payments.payment').selectAll().orderBy('id').execute())
const invoices = () =>
  t.as(company, (ctx) => ctx.tx.selectFrom('tax.invoice').select(['id', 'totalFils']).execute())
const setSession = (paymentId: string, state: 'paid' | 'unreachable' | 'pending') =>
  t.as(company, (ctx) =>
    ctx.tx.updateTable('payments.testSession').set({ state }).where('id', '=', paymentId).execute(),
  )

/** The message the gateway sends, as it would arrive over the internet. */
async function webhook(
  paymentId: string,
  amountFils: number,
  options: { secret?: string; state?: string } = {},
) {
  const account = await t.as(company, async (ctx) => {
    const row = await accountOf(ctx, 'test')
    if (!row) throw new Error('No gateway')
    return { id: row.id, secret: (await webhookSecretOf(ctx, row)) ?? '' }
  })
  const message = testWebhook(options.secret ?? account.secret, {
    ref: paymentId,
    state: options.state ?? 'paid',
    amountFils,
  })
  return t.app.http.inject({
    method: 'POST',
    url: `/api/payments/webhooks/${account.id}`,
    headers: { 'content-type': 'application/json', ...message.headers },
    payload: message.body,
  })
}

describe('a guest paying online', () => {
  it('counts the money when the gateway says so, before the guest is back, and only once', async () => {
    const { checkId, totalFils } = await order()
    const { paymentId, payUrl } = await start(checkId, totalFils, { tipFils: 500 })
    await expect(status(paymentId)).resolves.toMatchObject({ state: 'waiting', tipFils: 500 })
    // Coming back to the page proves nothing.
    expect(await recorded()).toHaveLength(0)

    const back = await payOnline(t, payUrl)
    expect(back).toContain(`/t/back?payment=${paymentId}`)
    // The webhook has already done the work.
    expect(await recorded()).toHaveLength(1)
    const [invoice] = await invoices()
    await expect(status(paymentId)).resolves.toMatchObject({ state: 'paid', invoiceId: invoice?.id })

    // The gateway sends it again, and again, and the check-back asks as well.
    await Promise.all([
      webhook(paymentId, totalFils + 500),
      webhook(paymentId, totalFils + 500),
      t.as(company, checkBack),
    ])
    expect((await webhook(paymentId, totalFils + 500)).statusCode).toBe(200)
    expect(await recorded()).toMatchObject([
      { id: paymentId, method: 'online', amountFils: totalFils, tipFils: 500 },
    ])
    expect(await invoices()).toHaveLength(1)

    await t.drainEvents()
    const balance = await books(company, TODAY)
    expect(balance['Online payments on the way to the bank']).toBe(totalFils + 500)
    expect(balance['Tips belonging to staff']).toBe(-500)
    expect(balance['Bills not yet matched to a payment']).toBeUndefined()
  })

  it('believes no message that is not signed with the account secret', async () => {
    const { checkId, totalFils } = await order()
    const { paymentId } = await start(checkId, totalFils)
    expect((await webhook(paymentId, totalFils, { secret: 'guessed' })).statusCode).toBe(401)
    const bare = await t.app.http.inject({
      method: 'POST',
      url: `/api/payments/webhooks/${paymentId}`,
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ ref: paymentId, state: 'paid' }),
    })
    expect(bare.statusCode).toBe(404)
    expect(await recorded()).toHaveLength(0)
    await expect(status(paymentId)).resolves.toMatchObject({ state: 'waiting' })
  })

  it('asks the gateway itself when the webhook never comes', async () => {
    const { checkId, totalFils } = await order()
    const { paymentId } = await start(checkId, totalFils)
    await setSession(paymentId, 'paid')
    t.clock.advance({ minutes: 2 })
    await t.as(company, checkBack)
    expect(await recorded()).toHaveLength(1)
    await expect(status(paymentId)).resolves.toMatchObject({ state: 'paid' })
  })

  it('gives up on a page nobody paid and closes it', async () => {
    const { checkId, totalFils } = await order()
    const { paymentId, payUrl } = await start(checkId, totalFils)
    t.clock.advance({ minutes: 32 })
    await t.as(company, checkBack)
    await expect(status(paymentId)).resolves.toMatchObject({ state: 'failed' })
    // The closed page takes no money.
    await payOnline(t, payUrl)
    expect(await recorded()).toHaveLength(0)
  })

  it('says so when the gateway cannot be asked, and sorts it out when it answers again', async () => {
    const { checkId, totalFils } = await order()
    const { paymentId } = await start(checkId, totalFils)
    await setSession(paymentId, 'unreachable')
    t.clock.advance({ minutes: 11 })
    await t.as(company, checkBack)
    await expect(status(paymentId)).resolves.toMatchObject({ state: 'in_doubt' })
    await setSession(paymentId, 'paid')
    await t.as(company, checkBack)
    await expect(status(paymentId)).resolves.toMatchObject({ state: 'paid' })
    expect(await recorded()).toHaveLength(1)
  })

  it('sends the money back by itself when the bill was paid meanwhile', async () => {
    const { checkId, totalFils } = await order()
    const { paymentId } = await start(checkId, totalFils)
    t.clock.advance({ minutes: 16 })
    await t.as(company, (ctx) =>
      applyPayment(ctx, checkId, {
        paymentId: ctx.newId(),
        method: 'cash',
        amountFils: totalFils,
        tipFils: 0,
      }),
    )
    await paidAtCompany(t, company, paymentId)
    await expect(status(paymentId)).resolves.toMatchObject({ state: 'failed', returned: true })
    expect(await recorded()).toMatchObject([{ id: paymentId, invoiceId: null }])
    expect(await invoices()).toHaveLength(1)
    await t.drainEvents()
    const balance = await books(company, TODAY)
    // Taken and sent back: nothing is left owing on either side.
    expect(balance['Bills not yet matched to a payment']).toBeUndefined()
    expect(balance['Online payments on the way to the bank']).toBeUndefined()
  })

  it('sends the money back by itself when the bill became smaller', async () => {
    const { order: full, checkId, totalFils } = await order(['margherita', 'latte'])
    const { paymentId } = await start(checkId, totalFils)
    await company.owner.call(orderingApi.cancelLine, {
      params: { id: full.lines[1]?.id ?? '' },
      body: { reason: 'Spilt', made: true },
    })
    await paidAtCompany(t, company, paymentId)
    await expect(status(paymentId)).resolves.toMatchObject({ state: 'failed', returned: true })
    expect(await invoices()).toHaveLength(0)
    expect(await recorded()).toHaveLength(1)
  })

  it('takes it as a part when the bill has grown', async () => {
    const { order: full, checkId, totalFils } = await order()
    const { paymentId } = await start(checkId, totalFils)
    await company.owner.call(orderingApi.addLines, {
      params: { id: full.id },
      body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
    })
    await paidAtCompany(t, company, paymentId)
    const done = await status(paymentId)
    expect(done).toMatchObject({ state: 'paid', amountFils: totalFils })
    expect(done.invoiceId).toBeUndefined()
    const view = await company.owner.call(orderingApi.order, { params: { id: full.id } })
    expect(view.checks[0]?.paidFils).toBe(totalFils)
    expect(view.checks[0]?.openFils).toBeGreaterThan(0)
  })

  it('does not believe a different amount', async () => {
    const { checkId, totalFils } = await order()
    const { paymentId } = await start(checkId, totalFils)
    expect((await webhook(paymentId, totalFils - 100)).statusCode).toBe(200)
    await expect(status(paymentId)).resolves.toMatchObject({ state: 'in_doubt' })
    expect(await recorded()).toHaveLength(0)
  })

  it('lets only one of two people pay the same money, and gives the same person the same page', async () => {
    const { checkId, totalFils } = await order()
    const [a, b] = await Promise.allSettled([
      start(checkId, totalFils, { reference: 'phone-a' }),
      start(checkId, totalFils, { reference: 'phone-b' }),
    ])
    expect([a.status, b.status].sort()).toEqual(['fulfilled', 'rejected'])
    const lost = a.status === 'rejected' ? a : (b as PromiseRejectedResult)
    expect(lost.reason).toMatchObject({ code: 'payment_in_progress' })

    const winner = a.status === 'fulfilled' ? 'phone-a' : 'phone-b'
    const first = (a.status === 'fulfilled' ? a : (b as PromiseFulfilledResult<{ paymentId: string }>)).value
    await expect(start(checkId, totalFils, { reference: winner })).resolves.toMatchObject({
      paymentId: first.paymentId,
    })
    // Changing their mind closes the old page.
    const other = await start(checkId, totalFils, { reference: winner, tipFils: 300 })
    expect(other.paymentId).not.toBe(first.paymentId)
    await expect(status(first.paymentId)).resolves.toMatchObject({ state: 'failed' })
  })

  it('takes a deposit for a reservation and books it as owed to the guest', async () => {
    const reservation = crypto.randomUUID()
    const { payUrl, paymentId } = await t.as(company, (ctx) =>
      startOnlinePayment(ctx, {
        purpose: 'deposit',
        reference: reservation,
        amountFils: 20_000,
        tipFils: 0,
        returnPath: '/book/done?x=1',
        language: 'ar',
      }),
    )
    expect(await payOnline(t, payUrl)).toContain(`/book/done?x=1&payment=${paymentId}`)
    expect(await recorded()).toMatchObject([{ purpose: 'deposit', referenceId: reservation }])
    await t.drainEvents()
    expect(await books(company, TODAY)).toMatchObject({ 'Guest deposits not yet used': -20_000 })
  })

  it('stays off until it is set up, and belongs to one company', async () => {
    const { checkId, totalFils } = await order()
    const { paymentId } = await start(checkId, totalFils)
    const other = await t.company()
    await expect(t.as(other, (ctx) => onlinePayment(ctx, paymentId))).rejects.toMatchObject({
      code: 'not_found',
    })
    await expect(
      t.as(other, (ctx) =>
        startOnlinePayment(ctx, {
          purpose: 'check',
          checkId,
          amountFils: totalFils,
          tipFils: 0,
          returnPath: '/t/x',
          language: 'en',
        }),
      ),
    ).rejects.toMatchObject({ code: 'online_payments_off' })
    await expect(start(checkId, totalFils, { returnPath: 'https://evil.example' })).rejects.toMatchObject({
      code: 'bad_return_path',
    })
  })
})
