import {
  identityApi,
  insightsApi,
  ledgerApi,
  orderingApi,
  paymentsApi,
  purchasingApi,
  type ReportKind,
  stockApi,
  taxApi,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from './floor-fixture.ts'
import { Client, createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { type SeededMenu, seedMenu } from './menu-fixture.ts'
import { counterOrder, giveTrn } from './payments-fixture.ts'

/**
 * One evening with everything that moves a figure: counter and table sales, a discount, a split bill, a void after the
 * bill was printed, a refund and a drawer that is short. Every report is then checked against the ledger and the VAT
 * return, to the fils.
 */

let t: TestApp
let company: TestCompany
let menu: SeededMenu

const DAY = '2027-01-01'
const id = () => newId()

const query = (report: ReportKind, extra: Record<string, string> = {}) =>
  company.owner.call(insightsApi.report, { params: { report }, query: { from: DAY, to: DAY, ...extra } })

/** The figures of one column of a report, by row key. */
const column = (r: Awaited<ReturnType<typeof query>>, key: string) => {
  const i = r.columns.findIndex((c) => c.key === key)
  expect(i, `column ${key} of ${r.report}`).toBeGreaterThanOrEqual(0)
  return Object.fromEntries(r.rows.map((row) => [row.code ?? row.name ?? row.key, row.values[i] as number]))
}
const total = (r: Awaited<ReturnType<typeof query>>, key: string) =>
  r.totals[r.columns.findIndex((c) => c.key === key)] as number

const balances = async () => {
  const { trialBalance } = await company.owner.call(ledgerApi.statements, { query: { from: DAY, to: DAY } })
  return Object.fromEntries(trialBalance.map((a) => [a.name, a.creditFils - a.debitFils]))
}

const dough = id()
const beans = id()

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company({ alcoholLicensed: true })
  await giveTrn(company)
  menu = await seedMenu(t, company)
  await seedTables(t, company)
  const owner = company.owner
  for (const [ingredientId, name] of [
    [dough, 'Pizza dough'],
    [beans, 'Coffee beans'],
  ] as const) {
    await owner.call(stockApi.saveIngredient, {
      params: { id: ingredientId },
      body: { name, category: 'dry', baseUnit: 'g' },
    })
  }
  for (const [item, ingredientId, grams] of [
    [menu.items.margherita, dough, 250],
    [menu.items.latte, beans, 18],
  ] as const) {
    await owner.call(stockApi.saveRecipe, {
      params: { kind: 'item', id: item },
      body: { outputQty: 1_000, lines: [{ ingredientId, qty: grams * 1_000 }] },
    })
  }
  const supplierId = id()
  await owner.call(purchasingApi.saveSupplier, { params: { id: supplierId }, body: { name: 'Gulf Foods' } })
  await owner.call(purchasingApi.postBill, {
    body: {
      supplierId,
      number: 'B-1',
      date: DAY,
      receiveNow: true,
      lines: [
        {
          account: 'stock',
          description: 'Dough',
          ingredientId: dough,
          qty: 10_000_000,
          netFils: 900,
          vatFils: 0,
        },
        {
          account: 'stock',
          description: 'Beans',
          ingredientId: beans,
          qty: 1_000_000,
          netFils: 900,
          vatFils: 0,
        },
      ],
    },
  })
  await t.drainEvents()

  await evening()
  await t.drainEvents()
}, 120_000)
afterAll(() => t.close())

async function payInFull(checkId: string, method: 'cash' | 'card' = 'cash') {
  const till = company.owner
  const check = await till.call(paymentsApi.check, { params: { id: checkId } })
  const amountFils = method === 'cash' ? check.cashDueFils : check.openFils
  if (method === 'card') {
    const paymentId = id()
    await till.call(paymentsApi.startCard, { params: { id: checkId }, body: { paymentId, amountFils } })
    const done = await till.call(paymentsApi.cardResult, {
      params: { id: paymentId },
      body: { result: 'approved' },
    })
    return done.invoiceId as string
  }
  const done = await till.call(paymentsApi.pay, {
    params: { id: checkId },
    body: { paymentId: id(), method, amountFils },
  })
  return done.invoiceId as string
}

async function evening() {
  const till = company.owner
  const shift = await till.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 30_000 } })

  // Counter, cash: two pizzas and a latte.
  const first = await counterOrder(till, [
    { menuItemId: menu.items.margherita, qty: 2_000 },
    { menuItemId: menu.items.latte, qty: 1_000 },
  ])
  await payInFull(first.checkId)

  // Counter, card, with a ten percent discount.
  const second = await counterOrder(till, [{ menuItemId: menu.items.latte, qty: 3_000 }])
  // Somebody else gives the discount: the report must name them, not whoever took the order.
  const manager = await t.person(company, 'manager', { name: 'Mansour', branchId: company.branchId })
  await manager.call(orderingApi.addDiscount, {
    params: { id: second.order.id },
    body: { kind: 'percent', value: 1_000, reason: 'Regular guest' },
  })
  await payInFull(second.checkId, 'card')

  // Takeaway that is refunded in full.
  const third = await counterOrder(till, [{ menuItemId: menu.items.mojito, qty: 1_000 }], { sawId: true })
  const refunded = await payInFull(third.checkId)
  await till.call(paymentsApi.refund, {
    params: { id: refunded },
    body: { refundId: id(), reason: 'Wrong drink' },
  })

  // A bill printed three times, then one latte taken off it.
  const fourth = await counterOrder(till, [
    { menuItemId: menu.items.latte, qty: 2_000 },
    { menuItemId: menu.items.margherita, qty: 1_000 },
  ])
  for (let i = 0; i < 3; i++) await till.call(orderingApi.printBill, { params: { id: fourth.checkId } })
  const latte = fourth.order.lines.find((l) => l.name === 'Latte')
  await till.call(orderingApi.cancelLine, {
    params: { id: latte?.id as string },
    body: { reason: 'Changed their mind', made: false },
  })
  await payInFull(fourth.checkId)

  // The drawer is counted short by 50 dirhams.
  const report = await till.call(paymentsApi.dayReport, { params: { day: DAY } })
  await till.call(paymentsApi.countShift, {
    params: { id: shift.id },
    body: { notes: [{ fils: 1, count: report.cash.expectedFils - 5_000 }] },
  })
  await till.call(paymentsApi.closeShift, {
    params: { id: shift.id },
    body: { toSafeFils: 0, reason: 'Not found' },
  })
}

describe('every report ties to the books and the VAT return', () => {
  it('agrees with the ledger on sales, charges and VAT', async () => {
    const [days, books] = [await query('days'), await balances()]
    const sales = ['Food sales', 'Drink sales', 'Alcohol sales', 'Shisha sales', 'Other sales']
    expect(total(days, 'net')).toBe(sales.reduce((s, name) => s + (books[name] ?? 0), 0))
    const vat = await company.owner.call(taxApi.vatReturn, { query: { from: DAY, to: '2027-03-31' } })
    const outputVat = vat.boxes.filter((b) => /^1[a-g]$/.test(b.box)).reduce((s, b) => s + b.vatFils, 0)
    expect(total(days, 'vat')).toBe(outputVat)
    expect(total(days, 'total')).toBe(
      total(days, 'net') + total(days, 'service') + total(days, 'fee') + total(days, 'vat'),
    )
  })

  it('gives the same total from every angle', async () => {
    const days = await query('days')
    for (const kind of ['hours', 'weekdays', 'channels', 'staff', 'tables', 'branches'] as const) {
      expect(total(await query(kind), 'net'), kind).toBe(total(days, 'net'))
    }
    // Lines carry no rounding or charges, so they add up to the net sales.
    for (const kind of ['items', 'sections', 'profit_dishes', 'profit_channels'] as const) {
      expect(total(await query(kind), 'net'), kind).toBe(total(days, 'net'))
    }
    const tax = await query('tax')
    expect(total(tax, 'vat')).toBe(total(days, 'vat'))
  })

  it('counts the money by method as the books do', async () => {
    const methods = await query('methods')
    const books = await balances()
    // Card money waits for the payout.
    expect(column(methods, 'amount').card).toBe(-(books['Card payments on the way to the bank'] ?? 0))
    const net = await query('days')
    expect(total(methods, 'amount')).toBe(total(net, 'total'))
  })

  it('has the cost the books have', async () => {
    const dishes = await query('profit_dishes')
    const books = await balances()
    const cost = -(books['Cost of food and drink sold'] ?? 0)
    expect(cost).toBeGreaterThan(0)
    expect(total(dishes, 'cost')).toBe(cost)
    expect(column(dishes, 'profit').Margherita).toBe(
      (column(dishes, 'net').Margherita ?? 0) - (column(dishes, 'cost').Margherita ?? 0),
    )
  })

  it('shows best sellers of one hour, beside what they earn', async () => {
    // Everything that evening was sold at noon in Dubai.
    const noon = await query('items', { hour: '12', group: 'drinks' })
    expect(column(noon, 'qty').Latte).toBeGreaterThan(0)
    expect(column(noon, 'profit_after_cost').Latte).toBeLessThan(column(noon, 'net').Latte ?? 0)
    expect((await query('items', { hour: '3' })).rows).toHaveLength(0)
  })

  it('sets New Year beside the New Year before', async () => {
    const days = await query('days', { compare: 'holiday' })
    expect(days.previousRange).toEqual({ from: '2026-01-01', to: '2026-01-01' })
  })

  it('ranks food and drinks apart', async () => {
    const food = await query('items', { group: 'food' })
    const drinks = await query('items', { group: 'drinks' })
    expect(Object.keys(column(food, 'qty'))).toEqual(['Margherita'])
    expect(Object.keys(column(drinks, 'qty')).sort()).toEqual(['Latte', 'Mojito'])
    expect(total(food, 'net') + total(drinks, 'net')).toBe(total(await query('days'), 'net'))
  })

  it('adds up along every row, to the total of every column', async () => {
    const parts = ['net', 'service', 'fee', 'vat', 'rounding']
    for (const report of ['days', 'hours', 'weekdays', 'channels', 'tables'] as const) {
      const found = await query(report)
      const at = (key: string) => found.columns.findIndex((c) => c.key === key)
      for (const values of [...found.rows.map((r) => r.values), found.totals]) {
        const sum = parts.reduce((s, key) => s + Number(values[at(key)]), 0)
        expect(sum, report).toBe(Number(values[at('total')]))
      }
      for (const key of [...parts, 'total']) {
        expect(total(found, key), `${report} ${key}`).toBe(
          found.rows.reduce((s, r) => s + Number(r.values[at(key)]), 0),
        )
      }
    }
    // The invoices list carries the same parts into its spreadsheet.
    const { items } = await company.owner.call(taxApi.listInvoices, { query: {} })
    expect(items.length).toBeGreaterThan(0)
    for (const i of items) {
      expect(i.netFils + i.serviceChargeFils + i.municipalityFeeFils + i.vatFils + i.roundingFils).toBe(
        i.totalFils,
      )
    }
  })

  it('gives prime cost by day, and full net profit per dish that adds up to the books', async () => {
    const prime = await query('prime')
    const books = await company.owner.call(ledgerApi.profitNow, { query: {} })
    const day = books.periods.find((p) => p.period === 'today')?.current
    expect(total(prime, 'net')).toBe(day?.salesFils)
    expect(total(prime, 'food')).toBe(day?.foodFils)
    expect(total(prime, 'prime')).toBe((day?.foodFils ?? 0) + (day?.staffFils ?? 0))

    const dishes = await query('profit_dishes')
    expect(total(dishes, 'net_profit')).toBe(day?.leftFils)
    expect(total(dishes, 'net_profit')).toBe(
      total(dishes, 'net') - total(dishes, 'cost') - total(dishes, 'overhead'),
    )
    // A share of half the menu would mean nothing, so it is not offered there.
    expect((await query('profit_dishes', { group: 'food' })).columns.map((c) => c.key)).not.toContain(
      'net_profit',
    )
  })

  it('builds a report of one’s own from safe choices, with the same figures', async () => {
    const byChannel = await query('custom', { by: 'channel', show: 'net,total', channel: 'counter' })
    expect(byChannel.columns.map((c) => c.key)).toEqual(['net', 'total'])
    expect(byChannel.rows.map((r) => r.code)).toEqual(['counter'])
    expect(total(byChannel, 'total')).toBe(total(await query('channels'), 'total'))
    const byDish = await query('custom', { by: 'dish', show: 'qty,net' })
    expect(total(byDish, 'net')).toBe(total(await query('items'), 'net'))
    for (const by of ['day', 'weekday', 'hour', 'table', 'staff', 'branch', 'section']) {
      expect((await query('custom', { by })).rows.length, by).toBeGreaterThan(0)
    }

    const report = { name: 'Counter by day', by: 'day' as const, show: ['net'], channel: 'counter' as const }
    const kept = id()
    await company.owner.call(insightsApi.saveCustomReport, { params: { id: kept }, body: report })
    expect(await company.owner.call(insightsApi.customReports)).toEqual([{ id: kept, ...report }])
    await company.owner.call(insightsApi.removeCustomReport, { params: { id: kept } })
    expect(await company.owner.call(insightsApi.customReports)).toEqual([])
  })

  it('answers a question in words with the figures of the report it means, and no others', async () => {
    const ask = (q: string) => company.owner.call(insightsApi.ask, { query: { q } })
    const days = await query('days')
    const sales = await ask('How much were sales today?')
    expect(sales).toMatchObject({ report: 'days', from: DAY, to: DAY, assumedPeriod: false })
    expect(sales.figures.find((f) => f.key === 'total')?.value).toBe(total(days, 'total'))

    const items = await query('items')
    const dish = await ask('كم بعنا من Margherita اليوم؟')
    expect(dish).toMatchObject({ report: 'items', dish: { id: menu.items.margherita } })
    expect(dish.figures.find((f) => f.key === 'net')?.value).toBe(column(items, 'net')['Margherita'])

    expect(await ask('Is the fridge broken?')).toMatchObject({ report: null, figures: [], top: [] })
    const waiter = await t.person(company, 'waiter', { branchId: company.branchId })
    await expect(waiter.call(insightsApi.ask, { query: { q: 'sales today' } })).rejects.toMatchObject({
      code: 'forbidden',
    })
  })

  it('lists the void after the bill, the discount and the refund', async () => {
    const voids = await query('voids')
    expect(voids.rows).toHaveLength(1)
    expect(voids.rows[0]?.values).toContain('Changed their mind')
    expect(voids.rows[0]?.values.at(-1)).toBe('yes')
    const discounts = await query('discounts')
    expect(discounts.rows[0]?.values).toContain('Regular guest')
    const given = discounts.columns.findIndex((c) => c.key === 'given_by')
    expect(discounts.rows[0]?.values[given]).toBe('Mansour')
    const days = await query('days')
    expect(total(discounts, 'discount')).toBe(3 * 200)
    const refunds = await query('refunds')
    expect(refunds.rows).toHaveLength(1)
    expect(total(refunds, 'total')).toBe(5_500)
    expect(total(days, 'bills')).toBe(4)
  })

  it('works out the same figures again from the documents', async () => {
    const before = await query('profit_dishes')
    const methods = await query('methods')
    const done = await company.owner.call(insightsApi.rebuild, { body: { from: DAY, to: DAY } })
    // Four invoices and one credit note.
    expect(done.documents).toBe(5)
    expect(await query('profit_dishes')).toEqual(before)
    expect(await query('methods')).toEqual(methods)
  })

  it('does not call a reissued invoice’s cost missing, nor count it twice', async () => {
    const before = await query('profit_dishes')
    const till = company.owner
    const { items } = await till.call(taxApi.listInvoices, { query: {} })
    const first = items.find((i) => i.number.endsWith('1'))
    await till.call(taxApi.reissueInvoice, {
      params: { id: first?.id as string },
      body: { buyer: { name: 'Gulf Trading LLC', trn: '100000000000003', address: 'Deira', emirate: 'DXB' } },
    })
    await t.drainEvents()
    const after = await query('profit_dishes')
    expect(after.totals).toEqual(before.totals)
    expect(after.costIncomplete).toBe(before.costIncomplete)
    expect((await query('refunds')).rows).toHaveLength(1)
    expect(total(await query('days'), 'bills')).toBe(4)
  })

  it('rebuilds at most three months at a time', async () => {
    await expect(
      company.owner.call(insightsApi.rebuild, { body: { from: '2026-01-01', to: DAY } }),
    ).rejects.toMatchObject({ code: 'period_too_long' })
  })

  it('takes nothing twice when an event is delivered again', async () => {
    const before = await query('days')
    await t.as(company, async (ctx) => {
      await ctx.tx
        .updateTable('platform.eventDelivery')
        .set({ status: 'pending', nextAttemptAt: ctx.now.toISOString() })
        .where('handler', 'like', 'insights.%')
        .execute()
    })
    await t.drainEvents()
    expect(await query('days')).toEqual(before)
    expect((await query('voids')).rows).toHaveLength(1)
  })
})

describe('the owner’s day', () => {
  it('shows sales, profit and what needs attention', async () => {
    const home = await company.owner.call(insightsApi.home, { query: {} })
    const days = await query('days')
    expect(home.salesFils).toBe(total(days, 'net'))
    expect(home.orders).toBe(4)
    const now = await company.owner.call(ledgerApi.profitNow, { query: {} })
    expect(home.profit?.netFils).toBe(now.periods.find((p) => p.period === 'today')?.current.leftFils)
    expect(home.attention.map((a) => a.kind)).toEqual(
      expect.arrayContaining(['void_after_bill', 'reprints', 'cash_short']),
    )
    expect(home.best.drinks[0]?.name).toBe('Latte')
    expect(home.worst.food.map((s) => s.name)).toContain('Steak by weight')
    expect(home.openTables).toEqual({ tables: 0, orders: 0, openFils: 0 })
  })

  it('told each thing once', async () => {
    const { items } = await company.owner.call(identityApi.listNotifications, { query: {} })
    const kinds = items.map((n) => n.kind).filter((k) => k.startsWith('insights.'))
    expect(kinds.sort()).toEqual(['insights.cash_short', 'insights.reprints', 'insights.void_after_bill'])
  })
})

describe('who may see what', () => {
  it('is closed to a waiter and shows a manager only their own branch', async () => {
    const waiter = await t.person(company, 'waiter')
    await expect(waiter.call(insightsApi.home, { query: {} })).rejects.toMatchObject({ status: 403 })
    const cashier = await t.person(company, 'cashier')
    await expect(
      cashier.call(insightsApi.report, { params: { report: 'days' }, query: { from: DAY, to: DAY } }),
    ).rejects.toMatchObject({ status: 403 })
    const other = await company.owner.call(identityApi.createBranch, {
      body: { name: 'Second', emirate: 'SHJ', venueTypes: ['cafe'] },
    })
    const manager = await t.person(company, 'manager', { branchId: other.id })
    const seen = await manager.call(insightsApi.report, {
      params: { report: 'days' },
      query: { from: DAY, to: DAY },
    })
    expect(seen.rows).toHaveLength(0)
    await expect(
      manager.call(insightsApi.report, {
        params: { report: 'days' },
        query: { from: DAY, to: DAY, branchId: company.branchId },
      }),
    ).rejects.toMatchObject({ status: 403 })
  })

  it('keeps costs and profit from somebody who may only see sales', async () => {
    const role = await company.owner.call(identityApi.saveRole, {
      params: { id: id() },
      body: { name: 'Floor lead', permissions: ['insights.view'] },
    })
    const created = await company.owner.call(identityApi.createUser, {
      body: {
        name: 'Lead',
        email: 'lead@example.com',
        password: 'correct horse battery',
        roles: [{ branchId: null, builtinRole: null, roleId: role.id }],
      },
    })
    expect(created.id).toBeTruthy()
    const login = await t.anonymous().call(identityApi.login, {
      body: { email: 'lead@example.com', password: 'correct horse battery' },
    })
    if (login.next !== 'done') throw new Error('Sign-in did not finish')
    const lead = new Client(t.app, {
      token: login.token,
      branchId: company.branchId,
      companyId: company.companyId,
    })
    const ask = (report: ReportKind) =>
      lead.call(insightsApi.report, { params: { report }, query: { from: DAY, to: DAY } })
    await expect(ask('profit_dishes')).rejects.toMatchObject({ status: 403 })
    const items = await ask('items')
    expect(items.columns.map((c) => c.key)).not.toContain('profit_after_cost')
    const branches = await ask('branches')
    expect(branches.columns.map((c) => c.key)).not.toContain('net_profit')
    expect(branches.columns.map((c) => c.key)).not.toContain('food_cost')
    const home = await lead.call(insightsApi.home, { query: {} })
    expect(home.profit).toBeNull()
    expect(home.drawers).toBeNull()
  })

  it('refuses a period that ends before it starts', async () => {
    await expect(
      company.owner.call(insightsApi.report, {
        params: { report: 'days' },
        query: { from: DAY, to: '2026-01-01' },
      }),
    ).rejects.toMatchObject({ code: 'bad_period' })
  })

  it('keeps another company out', async () => {
    const stranger = await t.company()
    const seen = await stranger.owner.call(insightsApi.report, {
      params: { report: 'days' },
      query: { from: DAY, to: DAY },
    })
    expect(seen.rows).toHaveLength(0)
    await expect(
      stranger.owner.call(insightsApi.report, {
        params: { report: 'days' },
        query: { from: DAY, to: DAY, branchId: company.branchId },
      }),
    ).rejects.toMatchObject({ status: 403 })
  })
})
