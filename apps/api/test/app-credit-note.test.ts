import { channelsApi, ledgerApi, paymentsApi, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { deliver, latte, margherita, orderMessage, registerForVat, seedApp } from './channels-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { type SeededMenu, seedMenu } from './menu-fixture.ts'

/** A credit note written on a delivery app's sale from the back office reaches the books and the app's figures. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu

beforeAll(async () => {
  t = await createTestApp()
  t.clock.set('2027-01-01T15:00:00Z')
  company = await t.company()
  await registerForVat(company)
  menu = await seedMenu(t, company)
})
afterAll(() => t.close())

const books = async () => {
  await t.drainEvents()
  const { trialBalance } = await company.owner.call(ledgerApi.statements, {
    query: { from: '2027-01-01', to: '2027-01-31' },
  })
  return Object.fromEntries(trialBalance.map((a) => [a.name, a.debitFils - a.creditFils]))
}

it('takes a credit note off what the app owes and off the app’s profit, part or whole', async () => {
  const app = await seedApp(company)
  const message = orderMessage(t.clock.now(), 'C1', [margherita(menu), latte(menu)])
  expect(await deliver(t, app, message)).toBe(200)
  await t.drainEvents()
  const [order] = (await company.owner.call(channelsApi.queue)).waiting
  await company.owner.call(channelsApi.accept, { params: { id: order?.id ?? '' } })
  await company.owner.call(channelsApi.handOver, { params: { id: order?.id ?? '' } })
  await t.drainEvents()
  expect((await books())['Owed by delivery apps']).toBe(6_500)
  const days = { from: '2027-01-01', to: '2027-01-31' }
  const sales = async () => (await company.owner.call(channelsApi.profit, { query: days }))[0]?.salesFils ?? 0
  const before = await sales()

  const [invoice] = (await company.owner.call(taxApi.listInvoices, { query: {} })).items
  const { invoice: document } = await company.owner.call(taxApi.getInvoice, {
    params: { id: invoice?.id ?? '' },
  })
  const drink = document.lines.find((l) => l.name === 'Latte')
  await company.owner.call(paymentsApi.creditInvoice, {
    params: { id: document.id },
    body: { refundId: crypto.randomUUID(), reason: 'Spilled', lines: [{ lineId: drink?.lineId ?? '' }] },
  })
  let now = await books()
  expect(now['Owed by delivery apps']).toBe(4_500)
  expect(now['Bills not yet matched to a payment'] ?? 0).toBe(0)
  expect(await sales()).toBeLessThan(before)

  await company.owner.call(paymentsApi.creditInvoice, {
    params: { id: document.id },
    body: { refundId: crypto.randomUUID(), reason: 'All of it', lines: null },
  })
  now = await books()
  expect(now['Owed by delivery apps'] ?? 0).toBe(0)
  expect(now['Bills not yet matched to a payment'] ?? 0).toBe(0)
  expect(await sales()).toBe(0)
})
