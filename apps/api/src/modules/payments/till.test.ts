import { identityApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import { roundToCoin } from '@mubinflow/core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { type Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { books, counterOrder, giveTrn, payOnline, useTestGateway } from '../../../test/payments-fixture.ts'
import { SYSTEM_ACTOR } from '../../platform/actor.ts'
import type { Ctx } from '../../platform/context.ts'
import { checkSilentCards } from './application/card.ts'
import { takePayment } from './application/pay.ts'
import { closeShift } from './application/shift.ts'
import { startOnlinePayment } from './index.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let cashier: Awaited<ReturnType<TestApp['person']>>
let manager: Awaited<ReturnType<TestApp['person']>>
const TODAY = '2027-01-01'

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

beforeEach(async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  company = await t.company()
  menu = await seedMenu(t, company)
  await giveTrn(company)
  cashier = await t.person(company, 'cashier')
  manager = await t.person(company, 'manager', { pin: '246810' })
})

type Item = 'margherita' | 'latte' | 'mojito' | 'steak'
const order = (items: Item[] = ['margherita'], who = cashier) =>
  counterOrder(
    who,
    items.map((item) => ({ menuItemId: menu.items[item], qty: 1_000 })),
  )
const id = () => crypto.randomUUID()
const openShift = (who = cashier, drawer = 'Till 1', floatFils = 20_000) =>
  who.call(paymentsApi.openShift, { body: { drawer, floatFils } })
const pay = (checkId: string, amountFils: number, extra: Record<string, unknown> = {}, who = cashier) =>
  who.call(paymentsApi.pay, {
    params: { id: checkId },
    body: { paymentId: id(), method: 'cash', amountFils, ...extra } as never,
  })
const card = async (
  checkId: string,
  amountFils: number,
  result: 'approved' | 'declined' | 'unsure' = 'approved',
) => {
  const paymentId = id()
  await cashier.call(paymentsApi.startCard, { params: { id: checkId }, body: { paymentId, amountFils } })
  return cashier.call(paymentsApi.cardResult, { params: { id: paymentId }, body: { result } })
}
const view = (checkId: string) => cashier.call(paymentsApi.check, { params: { id: checkId } })
const count = (table: 'payments.payment' | 'payments.refund' | 'tax.invoice') =>
  t.as(company, async (ctx) => (await ctx.tx.selectFrom(table).select('id').execute()).length)
const approval = async (permission: string) =>
  (
    await cashier.call(identityApi.approve, {
      body: { pin: '246810', permission, branchId: company.branchId } as never,
    })
  ).approvalToken
const closeBooks = async () => {
  await t.drainEvents()
  return books(company, TODAY)
}

describe('cash', () => {
  it('rounds to the coin, gives change and issues one invoice', async () => {
    await openShift()
    const bill = await order()
    await manager.call(orderingApi.addDiscount, {
      params: { id: bill.order.id },
      body: { kind: 'amount', value: 7, reason: 'test' },
    })
    const open = bill.totalFils - 7
    const { payable } = roundToCoin(open)
    const seen = await view(bill.checkId)
    expect(seen.cashDueFils).toBe(payable)

    const result = await pay(bill.checkId, payable, { tenderedFils: 20_000, tipFils: 500 })
    expect(result).toMatchObject({ changeFils: 20_000 - payable - 500, openFils: 0 })
    expect(result.invoiceId).not.toBeNull()
    const receipt = await cashier.call(paymentsApi.receipt, { params: { id: result.invoiceId as string } })
    expect(receipt.totals.totalFils).toBe(payable)

    const b = await closeBooks()
    expect(b['Cash in the tills']).toBe(20_000 + payable + 500)
    expect(b['Tips belonging to staff']).toBe(-500)
    expect(b['Bills not yet matched to a payment']).toBeUndefined()
  })

  it('needs an open shift', async () => {
    const bill = await order()
    await expect(pay(bill.checkId, bill.totalFils)).rejects.toMatchObject({ code: 'no_shift' })
  })

  it('refuses less cash than the amount', async () => {
    await openShift()
    const bill = await order()
    await expect(pay(bill.checkId, bill.totalFils, { tenderedFils: 100 })).rejects.toMatchObject({
      code: 'not_enough_cash',
    })
    expect(await count('payments.payment')).toBe(0)
  })
})

describe('never twice', () => {
  it('lets one of two tills take the same bill', async () => {
    await openShift()
    await openShift(manager, 'Till 2')
    const bill = await order()
    const results = await Promise.allSettled([
      pay(bill.checkId, bill.totalFils),
      pay(bill.checkId, bill.totalFils, {}, manager),
    ])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: { code: 'check_paid' } })
    expect(await count('payments.payment')).toBe(1)
    expect(await count('tax.invoice')).toBe(1)
  })

  it('takes a double tap once, whether or not the answer to the first arrived', async () => {
    await openShift()
    const bill = await order()
    const paymentId = id()
    const tap = () =>
      cashier.call(paymentsApi.pay, {
        params: { id: bill.checkId },
        body: { paymentId, method: 'cash', amountFils: 1_000, tenderedFils: 2_000 },
      })
    const [first, second] = await Promise.all([tap(), tap()])
    expect(first).toEqual(second)
    expect(await tap()).toEqual(first)
    expect(await count('payments.payment')).toBe(1)
    expect((await view(bill.checkId)).openFils).toBe(bill.totalFils - 1_000)
  })

  it('holds the money while a card is at the terminal', async () => {
    await openShift()
    const bill = await order()
    const start = () =>
      cashier.call(paymentsApi.startCard, {
        params: { id: bill.checkId },
        body: { paymentId: id(), amountFils: bill.totalFils },
      })
    const results = await Promise.allSettled([start(), start()])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    await expect(pay(bill.checkId, bill.totalFils)).rejects.toMatchObject({ code: 'payment_in_progress' })
    expect((await view(bill.checkId)).freeFils).toBe(0)
  })
})

describe('cards', () => {
  it('takes a bill with two methods and books each where it waits', async () => {
    await openShift()
    const bill = await order(['margherita', 'latte'])
    const first = await card(bill.checkId, 2_000)
    expect(first).toMatchObject({ state: 'paid', invoiceId: null })
    const rest = (await view(bill.checkId)).cashDueFils
    const last = await pay(bill.checkId, rest)
    expect(last.openFils).toBe(0)
    const b = await closeBooks()
    expect(Object.values(b).reduce((a, x) => a + x, 0)).toBe(0)
    expect(b['Cash in the tills']).toBe(20_000 + rest)
    expect(b['Bills not yet matched to a payment']).toBeUndefined()
  })

  it('keeps a card in doubt until somebody who may decides', async () => {
    const bill = await order()
    expect(await card(bill.checkId, bill.totalFils, 'unsure')).toMatchObject({ state: 'in_doubt' })
    const [doubt] = await cashier.call(paymentsApi.doubts)
    expect(doubt).toMatchObject({ method: 'card', received: false, amountFils: bill.totalFils })
    const decide = (approvalToken?: string) =>
      cashier.call(paymentsApi.resolve, {
        params: { id: doubt?.id as string },
        body: { decision: 'taken' },
        ...(approvalToken ? { approval: approvalToken } : {}),
      })
    await expect(decide()).rejects.toMatchObject({ status: 403 })
    expect(await decide(await approval('payments.resolve'))).toMatchObject({ state: 'paid' })
    expect((await view(bill.checkId)).status).toBe('paid')
    expect(await count('payments.payment')).toBe(1)
  })

  it('marks the order as unsure on the floor and on the order until it is settled', async () => {
    const bill = await order()
    await card(bill.checkId, bill.totalFils, 'unsure')
    const { orderId } = await view(bill.checkId)
    const marked = async () => ({
      floor: (await cashier.call(orderingApi.board)).orders.find((o) => o.id === orderId)?.paymentUnsure,
      order: (await cashier.call(orderingApi.order, { params: { id: orderId } })).paymentUnsure,
    })
    expect(await marked()).toEqual({ floor: true, order: true })
    const [doubt] = await cashier.call(paymentsApi.doubts)
    await manager.call(paymentsApi.resolve, {
      params: { id: doubt?.id as string },
      body: { decision: 'not_taken' },
    })
    expect(await marked()).toEqual({ floor: false, order: false })
  })

  it('treats a card nobody reported back about as in doubt', async () => {
    const bill = await order()
    await cashier.call(paymentsApi.startCard, {
      params: { id: bill.checkId },
      body: { paymentId: id(), amountFils: bill.totalFils },
    })
    t.clock.advance({ minutes: 6 })
    await t.as(company, (ctx) => checkSilentCards(ctx))
    expect(await cashier.call(paymentsApi.doubts)).toHaveLength(1)
  })
})

describe('the drawer', () => {
  it('is counted blind, explained when different, and left in the books as counted', async () => {
    const shift = await openShift()
    const bill = await order()
    const due = (await view(bill.checkId)).cashDueFils
    await pay(bill.checkId, due)

    const out = { kind: 'pay_out' as const, amountFils: 1_500, reason: 'Ice from the shop' }
    await expect(cashier.call(paymentsApi.drawer, { body: out })).rejects.toMatchObject({ status: 403 })
    await cashier.call(paymentsApi.drawer, { body: out, approval: await approval('payments.drawer') })

    const expected = 20_000 + due - 1_500
    const counted = await cashier.call(paymentsApi.countShift, {
      params: { id: shift.id },
      body: { notes: [{ fils: 100, count: Math.floor(expected / 100) - 10 }] },
    })
    expect(counted.needsReason).toBe(true)
    const close = (reason?: string) =>
      cashier.call(paymentsApi.closeShift, {
        params: { id: shift.id },
        body: { toSafeFils: 5_000, reason },
      })
    await expect(close()).rejects.toMatchObject({ code: 'reason_required' })
    expect(await close('Gave wrong change')).toMatchObject({
      status: 'closed',
      expectedCashFils: expected,
      countedCashFils: counted.countedFils,
    })

    const b = await closeBooks()
    expect(b['Cash in the tills']).toBe(counted.countedFils - 5_000)
    expect(b['Cash over or short']).toBe(expected - counted.countedFils)

    const report = await manager.call(paymentsApi.shiftReport, { params: { id: shift.id } })
    expect(report.cash).toMatchObject({ expectedFils: expected, payOutFils: 1_500, salesFils: due })

    // The next person finds what was left, and nothing is booked again for it.
    const next = await openShift(manager, 'Till 1', counted.countedFils - 5_000)
    expect(next.openingFloatFils).toBe(counted.countedFils - 5_000)
    await t.drainEvents()
    expect((await books(company, TODAY))['Cash in the tills']).toBe(counted.countedFils - 5_000)
  })

  it('books cash taken to the bank out of the till and into the bank, once approved', async () => {
    await openShift()
    const before = await closeBooks()
    const deposit = { kind: 'bank_deposit' as const, amountFils: 5_000, reason: 'Slip 4471' }
    await cashier.call(paymentsApi.drawer, { body: deposit, approval: await approval('payments.drawer') })
    const after = await closeBooks()
    const moved = (name: string) => (after[name] ?? 0) - (before[name] ?? 0)
    expect(moved('Cash in the tills')).toBe(-5_000)
    expect(moved('Bank')).toBe(5_000)
  })

  it('waits for the bank slip, which is confirmed once', async () => {
    await openShift()
    await cashier.call(paymentsApi.drawer, {
      body: { kind: 'bank_deposit', amountFils: 4_000, reason: 'Night safe' },
      approval: await approval('payments.drawer'),
    })
    const list = async () =>
      (await company.owner.call(paymentsApi.bankDeposits, { query: { from: TODAY, to: TODAY } })).filter(
        (d) => d.note === 'Night safe',
      )
    const [deposit] = await list()
    expect(deposit).toMatchObject({ amountFils: 4_000, slip: null })
    const confirm = (who: Client) =>
      who.call(paymentsApi.confirmDeposit, {
        params: { id: deposit?.id ?? '' },
        body: { reference: 'SL-77' },
      })
    await expect(confirm(cashier)).rejects.toMatchObject({ status: 403 })
    await confirm(company.owner)
    expect((await list())[0]?.slip).toMatchObject({ reference: 'SL-77' })
    await expect(confirm(company.owner)).rejects.toMatchObject({ code: 'deposit_confirmed' })
  })

  it('wants a second person for a slip, unless only one may confirm it', async () => {
    const own = await t.company()
    await own.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 10_000 } })
    const take = async (who: Client) => {
      await who.call(paymentsApi.drawer, {
        body: { kind: 'bank_deposit', amountFils: 1_000, reason: 'Bank' },
      })
      const rows = await own.owner.call(paymentsApi.bankDeposits, {
        query: { from: '2027-01-01', to: '2027-01-01' },
      })
      return rows.find((row) => !row.slip)?.id ?? ''
    }
    const confirm = (who: Client, id: string) =>
      who.call(paymentsApi.confirmDeposit, { params: { id }, body: { reference: 'SL-1' } })
    // The owner is the only one who may: they take it and confirm it.
    await confirm(own.owner, await take(own.owner))
    const accountant = await t.person(own, 'accountant')
    const second = await take(own.owner)
    await expect(confirm(own.owner, second)).rejects.toMatchObject({ code: 'second_person' })
    await confirm(accountant, second)
  })

  it('asks for a new count when money moved since', async () => {
    const shift = await openShift()
    await cashier.call(paymentsApi.countShift, {
      params: { id: shift.id },
      body: { notes: [{ fils: 10_000, count: 2 }] },
    })
    const bill = await order()
    await pay(bill.checkId, (await view(bill.checkId)).cashDueFils)
    await expect(
      cashier.call(paymentsApi.closeShift, { params: { id: shift.id }, body: { toSafeFils: 0 } }),
    ).rejects.toMatchObject({ code: 'count_again' })
  })

  it('belongs to one person and one drawer, and hands over', async () => {
    const shift = await openShift()
    await expect(openShift()).rejects.toMatchObject({ code: 'shift_open' })
    await expect(openShift(manager)).rejects.toMatchObject({ code: 'drawer_in_use' })
    await cashier.call(paymentsApi.countShift, {
      params: { id: shift.id },
      body: { notes: [{ fils: 10_000, count: 2 }] },
    })
    await cashier.call(paymentsApi.closeShift, {
      params: { id: shift.id },
      body: { toSafeFils: 0, handOverTo: manager.userId },
    })
    expect((await manager.call(paymentsApi.till)).shift).toMatchObject({ openingFloatFils: 20_000 })
    expect((await cashier.call(paymentsApi.till)).shift).toBeNull()
  })

  it('keeps a trading day together past midnight', async () => {
    // 23:30 in Dubai.
    t.clock.set('2027-01-01T19:30:00Z')
    const shift = await openShift()
    t.clock.set('2027-01-01T21:00:00Z')
    const bill = await order()
    await pay(bill.checkId, (await view(bill.checkId)).cashDueFils)
    expect(shift.businessDay).toBe('2027-01-01')
    const day = await manager.call(paymentsApi.dayReport, { params: { day: '2027-01-01' } })
    expect(day.cash.salesFils).toBeGreaterThan(0)
    expect(day.shifts).toHaveLength(1)
  })
})

describe('money back', () => {
  const paid = async (items: Item[] = ['margherita', 'latte']) => {
    await openShift(manager, 'Manager till')
    await openShift()
    const bill = await order(items)
    const result = await pay(bill.checkId, (await view(bill.checkId)).cashDueFils)
    return { bill, invoiceId: result.invoiceId as string }
  }
  const giveBack = (invoiceId: string, body: Record<string, unknown> = {}, who = manager) =>
    who.call(paymentsApi.refund, {
      params: { id: invoiceId },
      body: { refundId: id(), reason: 'Wrong dish', ...body } as never,
    })

  it('gives back one line in cash with a credit note, then the rest', async () => {
    const { bill, invoiceId } = await paid()
    const { invoice } = await cashier.call(paymentsApi.refundView, { params: { id: invoiceId } })
    const line = invoice.lines[0] as (typeof invoice.lines)[number]
    const preview = await cashier.call(paymentsApi.refundPreview, {
      params: { id: invoiceId },
      body: { lines: [{ lineId: line.lineId }] },
    })
    expect(preview.totalFils).toBeGreaterThan(0)
    expect(preview.totalFils).toBeLessThan(bill.totalFils)
    expect(await count('payments.refund')).toBe(0)

    const first = await giveBack(invoiceId, { lines: [{ lineId: line.lineId }] })
    expect(first).toMatchObject({ totalFils: preview.totalFils, cashFils: preview.totalFils })
    const second = await giveBack(invoiceId)
    expect(first.totalFils + second.totalFils).toBe(bill.totalFils)
    await expect(giveBack(invoiceId)).rejects.toThrow()

    const b = await closeBooks()
    expect(Object.values(b).reduce((a, x) => a + x, 0)).toBe(0)
    expect(b['Cash in the tills']).toBe(40_000)
    expect(b['Bills not yet matched to a payment']).toBeUndefined()
  })

  it('gives nothing back twice when asked twice at once', async () => {
    const { bill, invoiceId } = await paid()
    const refundId = id()
    const [a, b] = await Promise.all([giveBack(invoiceId, { refundId }), giveBack(invoiceId, { refundId })])
    expect(a.totalFils).toBe(bill.totalFils)
    expect(b.totalFils).toBe(bill.totalFils)
    expect(await count('payments.refund')).toBe(1)
  })

  it('needs the permission or a manager PIN', async () => {
    const { invoiceId } = await paid()
    await expect(giveBack(invoiceId, {}, cashier)).rejects.toMatchObject({ status: 403 })
    const done = await cashier.call(paymentsApi.refund, {
      params: { id: invoiceId },
      body: { refundId: id(), reason: 'Wrong dish' },
      approval: await approval('payments.refund'),
    })
    expect(done.cashFils).toBeGreaterThan(0)
  })

  it('asks for the card money to be given back on the terminal first', async () => {
    const bill = await order()
    const { invoiceId } = await card(bill.checkId, bill.totalFils)
    await expect(giveBack(invoiceId as string)).rejects.toMatchObject({ code: 'give_back_on_terminal' })
    expect(await count('payments.refund')).toBe(0)
    expect(await giveBack(invoiceId as string, { cardDone: true })).toMatchObject({ cashFils: 0 })
  })

  it('sends online money back through the payment company', async () => {
    await useTestGateway(company)
    const bill = await order()
    const started = await t.as(company, (ctx) =>
      startOnlinePayment(ctx, {
        purpose: 'check',
        checkId: bill.checkId,
        amountFils: bill.totalFils,
        tipFils: 0,
        returnPath: '/t/back',
        language: 'en',
      }),
    )
    await payOnline(t, started.payUrl)
    const invoiceId = (await view(bill.checkId)).invoiceId as string
    expect(await giveBack(invoiceId)).toMatchObject({ totalFils: bill.totalFils, inDoubt: false })
    const b = await closeBooks()
    expect(b['Online payments on the way to the bank']).toBeUndefined()
  })
})

describe('deposits', () => {
  it('are taken before and pay the bill later, once', async () => {
    await openShift()
    await cashier.call(paymentsApi.takeDeposit, {
      body: { paymentId: id(), method: 'cash', amountFils: 10_000, detail: 'Table for Saturday' },
    })
    const [deposit] = await cashier.call(paymentsApi.deposits)
    const bill = await order()
    const use = (amountFils: number) =>
      pay(bill.checkId, amountFils, { method: 'deposit', depositId: deposit?.id })
    await expect(use(20_000)).rejects.toThrow()
    await use(1_000)
    expect((await cashier.call(paymentsApi.deposits))[0]?.leftFils).toBe(9_000)
    const b = await closeBooks()
    expect(b['Guest deposits not yet used']).toBe(-9_000)
    await manager
      .call(paymentsApi.refundDeposit, {
        params: { id: deposit?.id as string },
        body: { refundId: id(), reason: 'Cancelled' },
      })
      .catch((error) => expect(error).toMatchObject({ code: 'no_shift' }))
  })
})

describe('whose money', () => {
  it('stays with its company and branch', async () => {
    const bill = await order()
    const other = await t.company()
    await expect(other.owner.call(paymentsApi.check, { params: { id: bill.checkId } })).rejects.toMatchObject(
      {
        status: 404,
      },
    )
    const second = await company.owner.call(identityApi.createBranch, {
      body: { name: 'Marina', emirate: 'DXB', venueTypes: ['restaurant'] },
    })
    const there = await t.person(company, 'manager', { branchId: second.id })
    await expect(there.call(paymentsApi.check, { params: { id: bill.checkId } })).rejects.toMatchObject({
      status: 404,
    })
  })

  it('is not taken by a waiter on account without permission', async () => {
    const waiter = await t.person(company, 'waiter')
    const bill = await order()
    await expect(
      pay(bill.checkId, bill.totalFils, { method: 'room_charge', detail: '412' }, waiter),
    ).rejects.toMatchObject({ status: 403 })
  })
})

describe('closing a shift while cash is being taken', () => {
  const asCashier = <T>(work: (ctx: Ctx) => Promise<T>) =>
    t.as(company, work, { ...SYSTEM_ACTOR, kind: 'user', id: cashier.userId, name: 'Cashier' })

  /** Does the work in a transaction of its own and holds it open until told to commit. */
  async function held(work: (ctx: Ctx) => Promise<unknown>) {
    const gate = Promise.withResolvers<void>()
    const worked = Promise.withResolvers<void>()
    const transaction = asCashier(async (ctx) => {
      await work(ctx)
      worked.resolve()
      await gate.promise
    })
    await Promise.race([worked.promise, transaction])
    return async () => {
      gate.resolve()
      await transaction
    }
  }

  /** Starts something that has to wait for the transaction above, and shows that it does. */
  async function waiting(promise: Promise<unknown>) {
    let settled = false
    const outcome = promise.then(
      () => 'done',
      (error: { code?: string }) => error.code ?? String(error),
    )
    void outcome.then(() => {
      settled = true
    })
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(settled).toBe(false)
    return { outcome }
  }

  async function counted() {
    const shift = await openShift()
    const bill = await order()
    await cashier.call(paymentsApi.countShift, {
      params: { id: shift.id },
      body: { notes: [{ fils: 10_000, count: 2 }] },
    })
    const cash = (ctx: Ctx) =>
      takePayment(ctx, bill.checkId, {
        paymentId: id(),
        method: 'cash',
        amountFils: bill.totalFils,
        tipFils: 0,
      })
    const close = (ctx: Ctx) => closeShift(ctx, shift.id, { toSafeFils: 0 })
    return { cash, close }
  }

  it('makes the close wait for the payment, and count again', async () => {
    const { cash, close } = await counted()
    const commit = await held(cash)
    const { outcome } = await waiting(asCashier(close))
    await commit()
    expect(await outcome).toBe('count_again')
  })

  it('makes the payment wait for the close, and find no shift', async () => {
    const { cash, close } = await counted()
    const commit = await held(close)
    const { outcome } = await waiting(asCashier(cash))
    await commit()
    expect(await outcome).toBe('no_shift')
    expect(await count('payments.payment')).toBe(0)
  })
})
