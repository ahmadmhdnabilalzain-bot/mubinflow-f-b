import { channelsApi, ledgerApi, type StatementInput } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { deliver, latte, orderMessage, registerForVat, seedApp } from './channels-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { type SeededMenu, seedMenu } from './menu-fixture.ts'

/** A payout file that lists an order twice, or one already paid: each order counts once. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let app: { id: string; secret: string }

beforeAll(async () => {
  t = await createTestApp()
  t.clock.set('2027-01-01T15:00:00Z')
  company = await t.company()
  await registerForVat(company)
  menu = await seedMenu(t, company)
  app = await seedApp(company)
  expect(await deliver(t, app, orderMessage(t.clock.now(), 'A1', [latte(menu)]))).toBe(200)
  await t.drainEvents()
  const [order] = (await company.owner.call(channelsApi.queue)).waiting
  await company.owner.call(channelsApi.accept, { params: { id: order?.id ?? '' } })
  await company.owner.call(channelsApi.handOver, { params: { id: order?.id ?? '' } })
  await t.drainEvents()
})
afterAll(() => t.close())

const books = async () => {
  await t.drainEvents()
  const { trialBalance } = await company.owner.call(ledgerApi.statements, {
    query: { from: '2027-01-01', to: '2027-01-31' },
  })
  expect(trialBalance.reduce((s, a) => s + a.debitFils - a.creditFils, 0)).toBe(0)
  return Object.fromEntries(trialBalance.map((a) => [a.name, a.debitFils - a.creditFils]))
}
const a1 = {
  ref: 'A1',
  net: '14.75',
  date: '2027-01-01',
  gross: '20.00',
  commission: '5.00',
  commissionVat: '0.25',
}
const read = (paidOn: string, rows: StatementInput['rows'], receivedFils?: number) =>
  company.owner.call(channelsApi.readStatement, {
    body: { appId: app.id, fileName: 'payout.csv', paidOn, receivedFils, columns: { ref: 'Order' }, rows },
  })
const book = (id: string) => company.owner.call(channelsApi.bookStatement, { params: { id } })

it('counts an order listed twice in one file once, and says so', async () => {
  const statement = await read('2027-01-05', [a1, a1], 1_475)
  expect(statement.differences.map((d) => [d.kind, d.ref, d.actualFils, d.claimFils])).toEqual([
    ['listed_twice', 'A1', 2_950, 0],
  ])
  await book(statement.id)
  const now = await books()
  expect(now['Owed by delivery apps']).toBeUndefined()
  expect(now['Delivery app commission']).toBe(500)
  expect(now.Bank).toBe(1_475)
})

it('does not clear an order twice when a later statement lists it again', async () => {
  const again = await read('2027-01-12', [a1], 1_475)
  expect(again.differences.map((d) => [d.kind, d.claimFils])).toEqual([['paid_twice', 0]])
  await book(again.id)
  const now = await books()
  expect(now['Owed by delivery apps']).toBeUndefined()
  expect(now['Delivery app commission']).toBe(500)
  // The money did arrive a second time: it shows as money that does not add up, not as less owed to us.
  expect(now.Bank).toBe(2_950)
  expect(now['Cash over or short']).toBe(-1_475)
})
