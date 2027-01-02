import {
  complianceApi,
  floorApi,
  guestsApi,
  identityApi,
  nightlifeApi,
  orderingApi,
  paymentsApi,
  taxApi,
} from '@mubinflow/contracts'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { books, counterOrder, giveTrn, useTestGateway } from '../../../test/payments-fixture.ts'
import { startOnlinePayment } from '../payments/index.ts'
import { applyPayment, openOrders, placeAppOrder } from './index.ts'

// Practise mode: nothing a trainee does may be sold, cooked from stock or booked.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const id = () => crypto.randomUUID()
const branchOf = async (owner: TestCompany['owner']) => {
  const me = await owner.call(identityApi.me)
  return { companyId: me.company.id, branchId: me.branches[0]?.id ?? '' }
}

async function venue() {
  const company = await t.company()
  const menu = await seedMenu(t, company)
  await giveTrn(company)
  const owner = company.owner
  await owner.call(orderingApi.startPractice, { body: {} })
  return { company, menu, owner }
}

/** Every record that a real sale leaves behind outside ordering. */
const traces = (company: TestCompany) =>
  t.as(company, async (ctx) => {
    const count = async (table: string) => {
      const { rows } = await sql<{ n: string }>`select count(*) as n from ${sql.table(table)}`.execute(ctx.tx)
      return Number(rows[0]?.n)
    }
    const events = await sql<{ type: string }>`select type from platform.event
      where type like 'ordering.%' or type like 'tax.%' or type like 'payments.%'`.execute(ctx.tx)
    return {
      events: events.rows.map((r) => r.type),
      invoices: await count('tax.invoice'),
      payments: await count('payments.payment'),
      stock: await count('stock.movement'),
      journal: await count('ledger.entry'),
    }
  })

const NOTHING = { events: [], invoices: 0, payments: 0, stock: 0, journal: 0 }

describe('a training shift', () => {
  it('sells a whole meal and leaves no invoice, money, stock or entry behind', async () => {
    const { company, menu, owner } = await venue()
    const before = await traces(company)
    const order = await counterOrder(owner, [{ menuItemId: menu.items.margherita, qty: 2_000 }])
    expect(order.order.practice).toBe(true)
    const pay = await owner.call(paymentsApi.check, { params: { id: order.checkId } })
    expect(pay.practice).toBe(true)
    // No shift is open: practice cash goes into no drawer.
    const body = {
      paymentId: id(),
      method: 'cash' as const,
      amountFils: pay.cashDueFils,
      tenderedFils: 20_000,
    }
    const paid = await owner.call(paymentsApi.pay, { params: { id: order.checkId }, body })
    expect(paid).toEqual({ changeFils: 20_000 - pay.cashDueFils, openFils: 0, invoiceId: null })
    const again = await owner.call(paymentsApi.pay, { params: { id: order.checkId }, body })
    expect(again.openFils).toBe(0)
    await t.drainEvents()
    expect(await traces(company)).toEqual(before)
    expect(before).toEqual(NOTHING)
    const closed = await owner.call(orderingApi.order, { params: { id: order.order.id } })
    expect(closed.status).toBe('closed')
    expect((await owner.call(orderingApi.history, { query: {} })).items).toEqual([])
    expect(await owner.call(taxApi.listInvoices, { query: {} })).toMatchObject({ items: [] })
  })

  it('takes a practice card payment without asking the terminal', async () => {
    const { company, menu, owner } = await venue()
    const order = await counterOrder(owner, [{ menuItemId: menu.items.latte, qty: 1_000 }])
    const done = await owner.call(paymentsApi.startCard, {
      params: { id: order.checkId },
      body: { paymentId: id(), amountFils: order.totalFils, tipFils: 0 },
    })
    expect(done).toMatchObject({ state: 'paid', openFils: 0, invoiceId: null })
    expect(await traces(company)).toEqual(NOTHING)
  })

  it('marks the bill as no tax invoice, and refuses online payment', async () => {
    const { menu, owner } = await venue()
    await useTestGateway({ owner } as TestCompany)
    const order = await counterOrder(owner, [{ menuItemId: menu.items.latte, qty: 1_000 }])
    await owner.call(orderingApi.printBill, { params: { id: order.checkId } })
    const bill = await owner.call(orderingApi.bill, { params: { id: order.checkId } })
    expect(bill.practice).toBe(true)
    expect(bill.seller.trn).toBeNull()
    await expect(
      t.as(await branchOf(owner), (ctx) =>
        startOnlinePayment(ctx, {
          purpose: 'check',
          checkId: order.checkId,
          amountFils: order.totalFils,
          tipFils: 0,
          returnPath: '/x',
          language: 'en',
        }),
      ),
    ).rejects.toMatchObject({ code: 'practice_no_online' })
  })

  it('keeps practice and real orders apart', async () => {
    const { company, menu, owner } = await venue()
    const waiter = await t.person(company, 'waiter')
    const practice = await counterOrder(owner, [{ menuItemId: menu.items.latte, qty: 1_000 }])
    const real = await counterOrder(waiter, [{ menuItemId: menu.items.latte, qty: 1_000 }])
    expect(real.order.practice).toBe(false)
    await expect(
      owner.call(orderingApi.addLines, {
        params: { id: real.order.id },
        body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }] },
      }),
    ).rejects.toMatchObject({ code: 'practice_only' })
    await expect(
      waiter.call(orderingApi.addLines, {
        params: { id: practice.order.id },
        body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }] },
      }),
    ).rejects.toMatchObject({ code: 'practice_order' })
    await expect(
      waiter.call(paymentsApi.pay, {
        params: { id: practice.checkId },
        body: { paymentId: id(), method: 'bank_transfer', amountFils: 100, detail: 'x' },
      }),
    ).rejects.toMatchObject({ code: 'practice_order' })
    await t.drainEvents()
    expect((await traces(company)).events).not.toContain('tax.invoice_issued')
  })

  it('needs a manager to start, and another company sees nothing of it', async () => {
    const { company } = await venue()
    const waiter = await t.person(company, 'waiter')
    await expect(waiter.call(orderingApi.startPractice, { body: {} })).rejects.toMatchObject({
      code: 'forbidden',
    })
    expect((await waiter.call(orderingApi.practice)).on).toBe(false)
    const manager = await t.person(company, 'manager')
    await manager.call(orderingApi.startPractice, { body: {} })
    await expect(
      waiter.call(orderingApi.stopPractice, { body: { userId: manager.userId } }),
    ).rejects.toMatchObject({ code: 'forbidden' })
    const other = await t.company()
    expect((await other.owner.call(orderingApi.practice)).people).toEqual([])
  })

  it('ends by itself and puts away what was left open, and a real order takes the table', async () => {
    const { company, menu, owner } = await venue()
    const waiter = await t.person(company, 'waiter')
    const { tables } = await owner.call(floorApi.quickSetup, {
      body: { areas: [{ name: 'Hall', count: 2, seats: 4 }] },
    })
    const [first, second] = tables.map((x) => x.id) as [string, string]
    const open = (who: typeof owner, table: string) =>
      who.call(orderingApi.openOrder, { body: { channel: 'waiter', tableIds: [table] } })
    const practice = await open(owner, first)
    await owner.call(orderingApi.addLines, {
      params: { id: practice.id },
      body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
    })
    const kitchen = await owner.call(orderingApi.kitchen, { query: {} })
    expect(kitchen.tickets).toMatchObject([{ practice: true }])
    expect(kitchen.allDay).toEqual([])

    const real = await open(waiter, first)
    expect(real.id).not.toBe(practice.id)
    expect(real.practice).toBe(false)
    expect((await owner.call(orderingApi.kitchen, { query: {} })).tickets).toEqual([])
    await expect(open(owner, first)).rejects.toMatchObject({ code: 'practice_table_real' })

    const left = await open(owner, second)
    t.clock.advance({ hours: 13 })
    await t.app.worker.runDueSchedules()
    expect((await waiter.call(orderingApi.order, { params: { id: left.id } })).status).toBe('cancelled')
    await t.drainEvents()
    expect((await traces(company)).stock).toBe(0)
  })
})

describe('money and value on a screen that practises', () => {
  it('refuses cards, deposits, shifts, the drawer and a real bill with one sentence', async () => {
    const company = await t.company()
    const menu = await seedMenu(t, company)
    const owner = company.owner
    const real = await counterOrder(owner, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
    const due = await owner.call(paymentsApi.check, { params: { id: real.checkId } })
    await owner.call(orderingApi.startPractice, { body: {} })
    const before = await traces(company)

    const tries = [
      () => owner.call(paymentsApi.openShift, { body: { drawer: 'Front', floatFils: 10_000 } }),
      () => owner.call(paymentsApi.drawer, { body: { kind: 'pay_in', amountFils: 500, reason: 'Change' } }),
      () =>
        owner.call(paymentsApi.sellValue, {
          body: { paymentId: id(), kind: 'gift_card', amountFils: 10_000, method: 'cash' },
        }),
      () => owner.call(guestsApi.issueValue, { body: { kind: 'gift_card', amount: 5_000 } }),
    ]
    for (const attempt of tries) await expect(attempt()).rejects.toThrow('practice_not_here')
    const pay = {
      paymentId: id(),
      method: 'cash' as const,
      amountFils: due.cashDueFils,
      tenderedFils: 20_000,
    }
    await expect(owner.call(paymentsApi.pay, { params: { id: real.checkId }, body: pay })).rejects.toThrow(
      'practice_only',
    )
    expect(await traces(company)).toEqual(before)
  })

  it('leaves nothing on the kitchen screen once practice ends, though the practice bill was paid', async () => {
    const { menu, owner } = await venue()
    const order = await counterOrder(owner, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
    const due = await owner.call(paymentsApi.check, { params: { id: order.checkId } })
    const pay = {
      paymentId: id(),
      method: 'cash' as const,
      amountFils: due.cashDueFils,
      tenderedFils: 20_000,
    }
    await owner.call(paymentsApi.pay, { params: { id: order.checkId }, body: pay })
    const kitchen = () => owner.call(orderingApi.kitchen, { query: {} })
    expect((await kitchen()).tickets).toHaveLength(1)
    await owner.call(orderingApi.stopPractice, { body: {} })
    expect((await kitchen()).tickets).toEqual([])
  })
})

describe('what other modules would hear', () => {
  it('hears nothing of a discount or a printed bill, and the owner figures leave practice out', async () => {
    const { company, menu, owner } = await venue()
    const order = await counterOrder(owner, [{ menuItemId: menu.items.latte, qty: 1_000 }])
    await owner.call(orderingApi.addDiscount, {
      params: { id: order.order.id },
      body: { kind: 'percent', value: 500, reason: 'Offer' },
    })
    await owner.call(orderingApi.printBill, { params: { id: order.checkId } })
    await t.drainEvents()
    expect((await traces(company)).events).toEqual([])
    const now = await t.as(company, (ctx) => openOrders(ctx))
    expect(now).toEqual({ tables: 0, orders: 0, openFils: 0 })
    await expect(owner.call(nightlifeApi.openTab, { body: { name: 'Sam' } })).rejects.toMatchObject({
      code: 'practice_not_here',
    })
    await expect(owner.call(nightlifeApi.tabs)).resolves.toEqual([])
  })
})

describe('after practising', () => {
  it('a real sale is invoiced and booked as usual', async () => {
    const { menu, owner } = await venue()
    await counterOrder(owner, [{ menuItemId: menu.items.latte, qty: 1_000 }])
    await owner.call(orderingApi.stopPractice, { body: {} })
    await owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 0 } })
    const order = await counterOrder(owner, [{ menuItemId: menu.items.latte, qty: 1_000 }])
    expect(order.order.number).toBe(1)
    const due = (await owner.call(paymentsApi.check, { params: { id: order.checkId } })).cashDueFils
    const paid = await owner.call(paymentsApi.pay, {
      params: { id: order.checkId },
      body: { paymentId: id(), method: 'cash', amountFils: due },
    })
    expect(paid.invoiceId).not.toBeNull()
    await t.drainEvents()
    const b = await books({ owner } as TestCompany, '2027-01-01')
    expect(Object.values(b).reduce((s, n) => s + n, 0)).toBe(0)
    expect(Object.keys(b).length).toBeGreaterThan(0)
  })
})

const notices = async (owner: TestCompany['owner']) =>
  (await owner.call(identityApi.listNotifications, { query: {} })).items.filter((n) =>
    n.kind.startsWith('ordering.practice'),
  )

describe('once the venue is selling', () => {
  /** A venue with one real sale behind it, which is enough to count as selling. */
  async function sellingVenue() {
    const company = await t.company()
    const menu = await seedMenu(t, company)
    const owner = company.owner
    await owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 0 } })
    const sale = await counterOrder(owner, [{ menuItemId: menu.items.latte, qty: 1_000 }])
    const due = (await owner.call(paymentsApi.check, { params: { id: sale.checkId } })).cashDueFils
    await owner.call(paymentsApi.pay, {
      params: { id: sale.checkId },
      body: { paymentId: id(), method: 'cash', amountFils: due },
    })
    const manager = await t.person(company, 'manager', { name: 'Omar' })
    return { company, menu, owner, manager, priceFils: sale.totalFils }
  }

  it('runs two hours on one screen, and the owner hears of the start and of what was made', async () => {
    const { company, menu, owner, manager, priceFils } = await sellingVenue()
    const started = await manager.call(orderingApi.startPractice, { body: {} })
    expect(Date.parse(started.endsAt ?? '') - t.app.services.clock.now().getTime()).toBe(2 * 3_600_000)
    expect(await notices(owner)).toMatchObject([
      { kind: 'ordering.practice_started', params: { name: 'Omar', where: 'Main' } },
    ])

    // The same person on another screen sells for real.
    const login = await t.anonymous().call(identityApi.login, {
      body: {
        email: (await owner.call(identityApi.listUsers)).find((u) => u.id === manager.userId)?.email ?? '',
        password: 'correct horse battery',
      },
    })
    if (login.next !== 'done') throw new Error('Sign-in did not finish')
    const elsewhere = new Client(t.app, { token: login.token, branchId: company.branchId })
    expect((await elsewhere.call(orderingApi.practice)).on).toBe(false)
    const real = await counterOrder(elsewhere, [{ menuItemId: menu.items.latte, qty: 1_000 }])
    expect(real.order.practice).toBe(false)

    await counterOrder(manager, [{ menuItemId: menu.items.latte, qty: 1_000 }])
    await counterOrder(manager, [{ menuItemId: menu.items.latte, qty: 2_000 }])
    await manager.call(orderingApi.stopPractice, { body: {} })
    const ended = (await notices(owner)).find((n) => n.kind === 'ordering.practice_ended')
    expect(ended?.params).toMatchObject({
      name: 'Omar',
      orders: 2,
      total: ((priceFils * 3) / 100).toFixed(2),
    })
    // The manager who practised is not the owner, and is not told about themselves.
    expect(await notices(manager)).toEqual([])
  })

  it('reports a shift that ran out by itself, once', async () => {
    const { menu, owner, manager } = await sellingVenue()
    await manager.call(orderingApi.startPractice, { body: {} })
    await counterOrder(manager, [{ menuItemId: menu.items.latte, qty: 1_000 }])
    t.clock.advance({ hours: 2, minutes: 1 })
    expect((await manager.call(orderingApi.practice)).on).toBe(false)
    await t.app.worker.runDueSchedules()
    t.clock.advance({ minutes: 20 })
    await t.app.worker.runDueSchedules()
    const ended = (await notices(owner)).filter((n) => n.kind === 'ordering.practice_ended')
    expect(ended.map((n) => n.params.orders)).toEqual([1])
  })

  it('never makes an order from outside into practice', async () => {
    const { manager, menu } = await sellingVenue()
    await manager.call(orderingApi.startPractice, { body: {} })
    const me = await manager.call(identityApi.me)
    const placed = t.as({ companyId: me.company.id, branchId: me.branches[0]?.id ?? '' }, async (ctx) =>
      placeAppOrder(ctx, {
        appName: 'App',
        lines: [{ menuItemId: menu.items.latte, qty: 1_000, unitPriceFils: 100 }],
      }),
    )
    const order = await placed
    expect((await manager.call(orderingApi.order, { params: { id: order.orderId } })).practice).toBe(false)
  })
})

describe('what a trainee must not leave behind at the floor', () => {
  it('no ID check in the compliance log, and no table to clear', async () => {
    const company = await t.company({ alcoholLicensed: true })
    const menu = await seedMenu(t, company)
    const tables = await seedTables(t, company)
    const owner = company.owner
    await owner.call(orderingApi.startPractice, { body: {} })
    const order = await owner.call(orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables.T1] },
    })
    await owner.call(orderingApi.idCheck, {
      params: { id: order.id },
      body: { kind: 'alcohol', outcome: 'passed', document: 'emirates_id' },
    })
    const view = await owner.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: menu.items.mojito, qty: 1_000 }], send: true },
    })
    expect((await owner.call(complianceApi.serving)).checks).toEqual([])
    const check = view.checks[0]
    await t.as(company, (ctx) =>
      applyPayment(ctx, check?.id ?? '', {
        paymentId: id(),
        method: 'card',
        amountFils: check?.openFils ?? 0,
        tipFils: 0,
      }),
    )
    expect((await owner.call(orderingApi.board)).toClear).toEqual([])
    await owner.call(orderingApi.stopPractice, { body: {} })
    expect((await owner.call(orderingApi.board)).toClear).toEqual([])
  })
})
