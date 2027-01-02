import { guestsApi, identityApi, inboxApi, ledgerApi, orderingApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { deliverOutbox } from '../src/modules/inbox/index.ts'
import { applyPayment } from '../src/modules/ordering/index.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { type SeededMenu, seedMenu } from './menu-fixture.ts'

/** One phone call, followed to the food, the message that it is ready, the money in the books and the visit. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  await company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  await company.owner.call(inboxApi.saveAccount, {
    params: { branchId: company.branchId },
    body: { channel: 'whatsapp', provider: 'test', phoneNumberId: '100200' },
  })
  await t.drainEvents()
})
afterAll(() => t.close())

it('turns a call into an order, says when it is ready, and books it to the fil', async () => {
  const guest = await company.owner.call(guestsApi.create, {
    body: { name: 'Yusuf Demir', phones: ['0503330001'] },
  })
  const { id: callId } = await company.owner.call(inboxApi.incomingCall, { body: { phone: '0503330001' } })
  await t.drainEvents()
  const [call] = await company.owner.call(inboxApi.ringing)
  expect(call).toMatchObject({ id: callId, caller: { name: 'Yusuf Demir' } })

  const order = await company.owner.call(orderingApi.openOrder, { body: { channel: 'phone' } })
  await company.owner.call(orderingApi.attachGuest, { params: { id: order.id }, body: { guestId: guest.id } })
  const sent = await company.owner.call(orderingApi.addLines, {
    params: { id: order.id },
    body: {
      send: true,
      lines: [{ menuItemId: menu.items.latte, qty: 2_000, choices: [] }],
    },
  })
  await t.drainEvents()
  const { tickets } = await company.owner.call(orderingApi.kitchen, { query: {} })
  for (const ticket of tickets.filter((k) => k.orderId === order.id)) {
    for (const from of ['new', 'preparing'] as const) {
      await company.owner.call(orderingApi.bumpTicket, { params: { id: ticket.id }, body: { from } })
    }
  }
  await t.drainEvents()
  await deliverOutbox(t.app.services)
  const threadId = call?.caller.threadId ?? ''
  const thread = await company.owner.call(inboxApi.thread, { params: { id: threadId } })
  expect(thread.messages.filter((m) => m.direction === 'out').map((m) => m.body)).toEqual([
    expect.stringContaining('is ready'),
  ])

  const check = sent.checks[0]
  const due = check?.openFils ?? 0
  await t.as(company, (ctx) =>
    applyPayment(ctx, check?.id ?? '', { paymentId: newId(), method: 'card', amountFils: due, tipFils: 0 }),
  )
  await t.drainEvents()
  const today = t.clock.now().toISOString().slice(0, 10)
  const { trialBalance } = await company.owner.call(ledgerApi.statements, {
    query: { from: today, to: today },
  })
  // VAT is 5/105 of the price that includes it, to the nearest fil.
  const vat = Math.round((due * 5) / 105)
  expect(due).toBeGreaterThan(0)
  expect(Object.fromEntries(trialBalance.map((a) => [a.name, a.debitFils - a.creditFils]))).toEqual({
    'Card payments on the way to the bank': due,
    'VAT collected on sales': -vat,
    'Drink sales': -(due - vat),
  })
  const visited = await company.owner.call(inboxApi.thread, { params: { id: threadId } })
  expect(visited.caller.guest).toMatchObject({ id: guest.id, visits: 1 })
})
