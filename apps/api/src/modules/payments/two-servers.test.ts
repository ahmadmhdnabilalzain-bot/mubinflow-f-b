import { identityApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from '../../../test/harness.ts'
import { books, counterOrder, payOnline, useTestGateway } from '../../../test/payments-fixture.ts'
import { createTwoServers, everything, until } from '../../../test/two-servers.ts'
import { startOnlinePayment } from './index.ts'

let servers: Awaited<ReturnType<typeof createTwoServers>>
/** The till, talking to the server in the venue. */
let till: Client
beforeAll(async () => {
  servers = await createTwoServers()
  const { company } = servers
  await useTestGateway(company)
  await servers.connect()
  const login = await servers.venue.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  till = new Client(servers.venue.app, { token: login.token, branchId: company.branchId })
}, 30_000)
afterAll(() => servers.close())

const margherita = () => [{ menuItemId: servers.menu.items.margherita, qty: 1_000 }]

describe('the till with a server in the venue', () => {
  it('opens, sells and counts with the line down, and the cloud books it when it is back', async () => {
    await servers.unplug()
    const shift = await till.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 10_000 } })
    const bill = await counterOrder(till, margherita())
    const due = (await till.call(paymentsApi.check, { params: { id: bill.checkId } })).cashDueFils
    const paid = await till.call(paymentsApi.pay, {
      params: { id: bill.checkId },
      body: { paymentId: crypto.randomUUID(), method: 'cash', amountFils: due },
    })
    expect(paid.invoiceId).not.toBeNull()
    await till.call(paymentsApi.countShift, {
      params: { id: shift.id },
      body: { notes: [{ fils: 5, count: (10_000 + due) / 5 }] },
    })
    await till.call(paymentsApi.closeShift, { params: { id: shift.id }, body: { toSafeFils: due } })

    servers.cable.plugIn()
    await servers.settled()
    await until('the cloud to have the books', async () => {
      await servers.cloud.drainEvents()
      return (await books(servers.company, '2027-01-01'))['Cash in the safe'] === due - 10_000
    })
    await until('both to agree', async () => {
      const [cloud, venue] = await Promise.all([
        everything(servers.cloud, servers.company),
        everything(servers.venue, servers.company),
      ])
      return ['payments.payment', 'payments.shift', 'payments.cash_movement', 'payments.receipt'].every(
        (table) => JSON.stringify(cloud[table]) === JSON.stringify(venue[table]),
      )
    })
    const inCloud = await servers.company.owner.call(paymentsApi.shifts, {
      query: { from: '2027-01-01', to: '2027-01-01' },
    })
    expect(inCloud).toMatchObject([{ status: 'closed', expectedCashFils: 10_000 + due }])
  })

  it('puts money paid online on the bill at the venue, though the message reaches the cloud', async () => {
    const bill = await counterOrder(till, margherita())
    const started = await servers.venue.as(servers.company, (ctx) =>
      startOnlinePayment(ctx, {
        purpose: 'check',
        checkId: bill.checkId,
        amountFils: bill.totalFils,
        tipFils: 0,
        returnPath: '/t/back',
        language: 'en',
      }),
    )
    await until('the payment page to exist in the cloud', async () =>
      servers.cloud.as(servers.company, async (ctx) => {
        const found = await ctx.tx
          .selectFrom('payments.attempt')
          .select('id')
          .where('id', '=', started.paymentId)
          .executeTakeFirst()
        return !!found
      }),
    )
    await payOnline(servers.cloud, started.payUrl)
    await until('the bill to be paid at the venue', async () => {
      await servers.venue.drainEvents()
      return (await till.call(paymentsApi.check, { params: { id: bill.checkId } })).status === 'paid'
    })
  })
})
