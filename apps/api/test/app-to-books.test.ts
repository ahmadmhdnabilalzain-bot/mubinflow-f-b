import { channelsApi, identityApi, ledgerApi, type StatementInput, stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { deliver, latte, margherita, orderMessage, registerForVat, seedApp } from './channels-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { type SeededMenu, seedMenu } from './menu-fixture.ts'

/** An evening of app orders, followed to the payout and the books, to the fil. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let app: { id: string; secret: string }
const dough = newId()

beforeAll(async () => {
  t = await createTestApp()
  t.clock.set('2027-01-01T15:00:00Z')
  company = await t.company()
  await registerForVat(company)
  menu = await seedMenu(t, company)
  app = await seedApp(company)
  await company.owner.call(stockApi.saveIngredient, {
    params: { id: dough },
    body: { name: 'Pizza dough', category: 'dry', baseUnit: 'g' },
  })
  await company.owner.call(stockApi.saveRecipe, {
    params: { kind: 'item', id: menu.items.margherita },
    body: { outputQty: 1_000, lines: [{ ingredientId: dough, qty: 250_000 }] },
  })
})
afterAll(() => t.close())

const books = async () => {
  await t.drainEvents()
  const { trialBalance } = await company.owner.call(ledgerApi.statements, {
    query: { from: '2027-01-01', to: '2027-01-31' },
  })
  return Object.fromEntries(trialBalance.map((a) => [a.name, a.debitFils - a.creditFils]))
}

const sell = async (ref: string, lines: Parameters<typeof orderMessage>[2], changes = {}) => {
  expect(await deliver(t, app, orderMessage(t.clock.now(), ref, lines, changes))).toBe(200)
  await t.drainEvents()
  const order = (await company.owner.call(channelsApi.queue)).waiting.find((o) => o.code === ref)
  if (!order) throw new Error('not waiting')
  await company.owner.call(channelsApi.accept, { params: { id: order.id } })
  await company.owner.call(channelsApi.handOver, { params: { id: order.id } })
  await t.drainEvents()
}

const row = (ref: string, net: string, rest: Partial<StatementInput['rows'][number]> = {}) => ({
  ref,
  net,
  date: '2027-01-01',
  ...rest,
})
const read = (paidOn: string, rows: StatementInput['rows'], receivedFils?: number) =>
  company.owner.call(channelsApi.readStatement, {
    body: {
      appId: app.id,
      fileName: 'talabat.xlsx',
      paidOn,
      receivedFils,
      columns: { ref: 'Order ID' },
      rows,
    },
  })

let first: string

it('books the sales as money the app owes', async () => {
  await sell('A1', [margherita(menu, 2), latte(menu)])
  await sell('A2', [margherita(menu)], { discountFils: 500 })
  await sell('A3', [latte(menu)])
  const now = await books()
  expect(now['Owed by delivery apps']).toBe(17_000)
})

it('finds what the app took without agreeing to it', async () => {
  const statement = await read(
    '2027-01-05',
    [
      row('A1', '81.12', { gross: '110.00', commission: '-27.50', commissionVat: '-1.38' }),
      // Thirty per cent instead of twenty-five.
      row('A2', '25.82', { gross: '45.00', commission: '13.50', commissionVat: '0.68', promotion: '5.00' }),
      row('ZZ9', '-10.00'),
    ],
    9_694,
  )
  first = statement.id
  expect(statement.netFils).toBe(9_694)
  expect(
    statement.differences
      .map((d) => [d.kind, d.ref, d.claimFils])
      .sort((a, b) => String(a).localeCompare(String(b))),
  ).toEqual([
    ['commission_differs', 'A2', 225],
    ['missing', 'A3', 1_475],
    ['not_ours', 'ZZ9', 1_000],
    ['vat_differs', 'A2', 12],
  ])
})

it('enters the payout: bank, commission, its VAT, and the disputed money stays owed', async () => {
  await company.owner.call(channelsApi.bookStatement, { params: { id: first } })
  const now = await books()
  // A2's 2.37, all of A3, and the charge for an order we do not know.
  expect(now['Owed by delivery apps']).toBe(237 + 2_000 + 1_000)
  expect(now['Delivery app commission']).toBe(2_750 + 1_125)
  expect(now.Bank).toBe(9_694)
  await expect(company.owner.call(channelsApi.bookStatement, { params: { id: first } })).rejects.toThrow()
  await expect(read('2027-01-05', [row('A1', '96.94')])).rejects.toThrow()
})

it('books an accepted deduction as a cost, and a later payment closes the claim', async () => {
  const statement = await company.owner.call(channelsApi.statement, { params: { id: first } })
  for (const difference of statement.differences.filter((d) => d.ref === 'A2')) {
    await company.owner.call(channelsApi.acceptDifference, { params: { id: difference.id } })
    await expect(
      company.owner.call(channelsApi.acceptDifference, { params: { id: difference.id } }),
    ).rejects.toThrow()
  }
  let now = await books()
  expect(now['Owed by delivery apps']).toBe(2_000 + 1_000)
  expect(now['Delivery app commission']).toBe(2_750 + 1_350)

  const second = await read('2027-01-12', [
    row('A3', '14.75', { gross: '20.00', commission: '5.00', commissionVat: '0.25' }),
  ])
  expect(second.differences).toEqual([])
  await company.owner.call(channelsApi.bookStatement, { params: { id: second.id } })
  now = await books()
  expect(now['Owed by delivery apps']).toBe(1_000)
  expect(now.Bank).toBe(9_694 + 1_475)
  expect(
    (await company.owner.call(channelsApi.statement, { params: { id: first } })).differences,
  ).toContainEqual(expect.objectContaining({ kind: 'missing', state: 'paid' }))
})

it('reverses a sale the app refunded, with a credit note', async () => {
  const before = await books()
  await sell('A4', [latte(menu)])
  const statement = await read('2027-01-19', [row('A4', '0.00', { gross: '20.00', refund: '20.00' })])
  expect(statement.differences).toEqual([
    expect.objectContaining({ kind: 'refund', claimFils: 2_000, canReverse: false }),
  ])
  await company.owner.call(channelsApi.bookStatement, { params: { id: statement.id } })
  const booked = await company.owner.call(channelsApi.statement, { params: { id: statement.id } })
  expect(booked.differences[0]?.canReverse).toBe(true)
  await company.owner.call(channelsApi.reverseSale, { params: { id: booked.differences[0]?.id ?? '' } })
  const after = await books()
  expect(after['Owed by delivery apps']).toBe(before['Owed by delivery apps'])
  expect(after.Bank).toBe(before.Bank)
})

it('books a charge for an order we do not know as a cost once it is accepted', async () => {
  const statement = await company.owner.call(channelsApi.statement, { params: { id: first } })
  const unknown = statement.differences.find((d) => d.kind === 'not_ours')
  await company.owner.call(channelsApi.acceptDifference, { params: { id: unknown?.id ?? '' } })
  const now = await books()
  expect(now['Owed by delivery apps']).toBeUndefined()
  expect(now['Delivery app commission']).toBe(2_750 + 1_350 + 500 + 1_000)
})

it('shows what the app leaves after commission, packaging and food', async () => {
  const [profit] = await company.owner.call(channelsApi.profit, {
    query: { from: '2027-01-01', to: '2027-01-31' },
  })
  // A1, A2 and A3. A4 is reversed.
  expect(profit).toMatchObject({ orders: 3, packagingFils: 450, discountFils: 500, costIncomplete: true })
  expect(profit?.commissionFils).toBe(2_750 + 1_350 + 500)
  expect(profit?.profitFils).toBe(
    (profit?.salesFils ?? 0) - (profit?.commissionFils ?? 0) - 450 - (profit?.foodFils ?? 0),
  )
})

it('shows what each dish leaves, adding up to what the app leaves', async () => {
  const days = { from: '2027-01-01', to: '2027-01-31' }
  const [app] = await company.owner.call(channelsApi.profit, { query: days })
  const dishes = await company.owner.call(channelsApi.dishProfit, { query: days })
  const sum = (key: 'salesFils' | 'commissionFils' | 'packagingFils' | 'foodFils' | 'deductionsFils') =>
    dishes.reduce((s, d) => s + d[key], 0)
  // The same sales and, from the payout files, the same commission: the accepted thirty per cent included.
  expect(sum('salesFils')).toBe(app?.salesFils)
  expect(sum('commissionFils')).toBe(app?.commissionFils)
  expect(sum('deductionsFils')).toBe(0)
  // A4 was refunded after it was made: no sale, but its food and box are counted here.
  expect(sum('packagingFils')).toBe((app?.packagingFils ?? 0) + 150)
  expect(sum('foodFils')).toBeGreaterThanOrEqual(app?.foodFils ?? 0)
  expect(dishes.every((d) => d.estimatedOrders === 0)).toBe(true)
  // Worst first.
  expect(dishes.map((d) => d.profitFils)).toEqual([...dishes.map((d) => d.profitFils)].sort((a, b) => a - b))
})

it('says when a commission comes from the contract, with no payout file yet', async () => {
  await sell('A5', [margherita(menu)])
  const dishes = await company.owner.call(channelsApi.dishProfit, {
    query: { from: '2027-01-01', to: '2027-01-31' },
  })
  const pizza = dishes.find((d) => d.menuItemId === menu.items.margherita)
  expect(pizza?.estimatedOrders).toBe(1)
  expect(pizza?.commissionFils).toBeGreaterThan(0)
})

it('shows somebody of one branch nothing of another', async () => {
  await company.owner.call(identityApi.createBranch, {
    body: { name: 'Second', emirate: 'SHJ', venueTypes: ['restaurant'] },
  })
  const me = await company.owner.call(identityApi.me)
  const second = me.branches.find((b) => b.name === 'Second')?.id ?? ''
  const manager = await t.person(company, 'manager', { branchId: second })
  const days = { from: '2027-01-01', to: '2027-01-31' }
  expect(await manager.call(channelsApi.dishProfit, { query: days })).toEqual([])
  const apps = await manager.call(channelsApi.profit, { query: days })
  expect(apps.reduce((sum, a) => sum + a.orders, 0)).toBe(0)
})
