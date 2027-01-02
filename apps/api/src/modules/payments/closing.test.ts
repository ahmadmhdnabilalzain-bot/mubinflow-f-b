import { identityApi, ledgerApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import { roundToCoin } from '@mubinflow/core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { books, counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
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
  manager = await t.person(company, 'manager', { pin: '246810' })
})

const id = () => crypto.randomUUID()
const openShift = () => manager.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 20_000 } })
const sell = async () => {
  const bill = await counterOrder(
    manager,
    [menu.items.margherita, menu.items.latte].map((menuItemId) => ({ menuItemId, qty: 1_000 })),
  )
  // Seven fils off, so that no line comes to a whole coin.
  await manager.call(orderingApi.addDiscount, {
    params: { id: bill.order.id },
    body: { kind: 'amount', value: 7, reason: 'test' },
  })
  const due = (await manager.call(paymentsApi.check, { params: { id: bill.checkId } })).cashDueFils
  const paid = await manager.call(paymentsApi.pay, {
    params: { id: bill.checkId },
    body: { paymentId: id(), method: 'cash', amountFils: due },
  })
  return { due, invoiceId: paid.invoiceId as string }
}
const closeShift = async (toSafeFils: number, countedFils: number, reason?: string) => {
  const shift = (await manager.call(paymentsApi.till)).shift
  const shiftId = shift?.id ?? ''
  await manager.call(paymentsApi.countShift, {
    params: { id: shiftId },
    body: { notes: [{ fils: 1, count: countedFils }] },
  })
  await manager.call(paymentsApi.closeShift, { params: { id: shiftId }, body: { toSafeFils, reason } })
  return shiftId
}

describe('a cash refund', () => {
  it('is handed over in coins that exist, with the odd fils booked as rounding', async () => {
    await openShift()
    const { due, invoiceId } = await sell()
    const { invoice } = await manager.call(paymentsApi.refundView, { params: { id: invoiceId } })
    const lines = [{ lineId: invoice.lines[0]?.lineId as string }]
    const preview = await manager.call(paymentsApi.refundPreview, {
      params: { id: invoiceId },
      body: { lines },
    })
    const { payable } = roundToCoin(preview.totalFils)
    expect(payable).not.toBe(preview.totalFils)

    const refundId = id()
    const give = () =>
      manager.call(paymentsApi.refund, {
        params: { id: invoiceId },
        body: { refundId, lines, reason: 'Wrong dish' },
      })
    expect(await give()).toMatchObject({ totalFils: payable, cashFils: payable })
    // Asked again, the same answer.
    expect(await give()).toMatchObject({ totalFils: payable, cashFils: payable })

    await t.drainEvents()
    const b = await books(company, TODAY)
    expect(b['Cash in the tills']).toBe(20_000 + due - payable)
    expect(Object.values(b).reduce((a, x) => a + x, 0)).toBe(0)

    // An honest drawer is not a fil out.
    const shiftId = await closeShift(0, 20_000 + due - payable)
    const report = await manager.call(paymentsApi.shiftReport, { params: { id: shiftId } })
    expect(report.cash).toMatchObject({ refundsFils: payable, expectedFils: 20_000 + due - payable })
    expect(report.differences).toEqual([])
  })
})

describe('the report of a closed drawer', () => {
  it('says what went to the safe at closing, what was out and why', async () => {
    await openShift()
    const { due } = await sell()
    const shiftId = await closeShift(15_000, 20_000 + due - 500, 'Gave wrong change')
    const expected = { droppedFils: 0, closingDropFils: 15_000, differenceFils: -500 }
    const differences = [
      { drawer: 'Till 1', name: expect.any(String), differenceFils: -500, reason: 'Gave wrong change' },
    ]
    const shift = await manager.call(paymentsApi.shiftReport, { params: { id: shiftId } })
    expect(shift.cash).toMatchObject(expected)
    expect(shift.differences).toEqual(differences)
    const day = await manager.call(paymentsApi.dayReport, { params: { day: TODAY } })
    expect(day.cash).toMatchObject(expected)
    expect(day.differences).toEqual(differences)
    // The float is named by its kind, in the reader's language. No English words are stored beside it.
    expect(shift.movements.find((m) => m.kind === 'float')?.reason ?? '').toBe('')
  })
})

describe('a pass that is sold', () => {
  it('is called a pass in the list of payments and in the journal', async () => {
    await openShift()
    await manager.call(paymentsApi.sellValue, {
      body: {
        paymentId: id(),
        kind: 'pass',
        amountFils: 15_000,
        uses: 10,
        menuItemIds: [menu.items.latte],
        method: 'cash',
      },
    })
    const listed = await manager.call(paymentsApi.list, { query: { from: TODAY, to: TODAY } })
    expect(listed.map((r) => r.purpose)).toEqual(['pass'])
    await t.drainEvents()
    const journal = await company.owner.call(ledgerApi.journal)
    expect(journal.items.map((e) => e.memoKey)).toContain('payment_pass')
    expect(journal.items.map((e) => e.memoKey)).not.toContain('payment_gift_card')
  })
})

describe('the day report while a drawer is still open', () => {
  it('says how much of what is expected has not been counted yet', async () => {
    await openShift()
    const { due } = await sell()
    await closeShift(0, 20_000 + due)
    await openShift()
    const day = await manager.call(paymentsApi.dayReport, { params: { day: TODAY } })
    // One drawer: it was reopened holding 200.00, so the sale's money left it in between.
    expect(day.cash).toMatchObject({
      floatFils: 20_000,
      droppedFils: due,
      expectedFils: 20_000,
      stillOpenFils: 20_000,
      countedFils: null,
    })
    await closeShift(0, 20_000)
    const closed = await manager.call(paymentsApi.dayReport, { params: { day: TODAY } })
    expect(closed.cash.stillOpenFils).toBe(0)
  })
})

describe('what the till itself moves to the safe', () => {
  it('stands on the report as its own figure, with no English words beside it (open fault 124)', async () => {
    await openShift()
    const { due } = await sell()
    const shiftId = await closeShift(5_000, 20_000 + due)
    const report = await manager.call(paymentsApi.shiftReport, { params: { id: shiftId } })
    expect(report.cash.closingDropFils).toBe(5_000)
    // The till's own move is no movement somebody typed a reason for.
    expect(report.movements.map((m) => [m.kind, m.reason])).toEqual([['float', '']])
  })
})

describe('cash in the drawer that is no sale', () => {
  it('is told apart from cash sales on the shift report (open fault 141)', async () => {
    await openShift()
    const { due } = await sell()
    await manager.call(paymentsApi.sellValue, {
      body: {
        paymentId: id(),
        kind: 'pass',
        amountFils: 15_000,
        uses: 10,
        menuItemIds: [menu.items.latte],
        method: 'cash',
      },
    })
    const shift = (await manager.call(paymentsApi.till)).shift
    const report = await manager.call(paymentsApi.shiftReport, { params: { id: shift?.id ?? '' } })
    expect(report.cash).toMatchObject({
      salesFils: due,
      aheadFils: 15_000,
      expectedFils: 20_000 + due + 15_000,
    })
  })
})

describe('a card refund at the till', () => {
  it('stands on the shift report, so that it agrees with the card machine', async () => {
    await openShift()
    const bill = await counterOrder(manager, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
    const total = (await manager.call(paymentsApi.check, { params: { id: bill.checkId } })).openFils
    const paymentId = id()
    await manager.call(paymentsApi.startCard, {
      params: { id: bill.checkId },
      body: { paymentId, amountFils: total },
    })
    const paid = await manager.call(paymentsApi.cardResult, {
      params: { id: paymentId },
      body: { result: 'approved' },
    })
    const invoiceId = paid.invoiceId ?? ''
    const view = await manager.call(paymentsApi.refundView, { params: { id: invoiceId } })
    await manager.call(paymentsApi.refund, {
      params: { id: invoiceId },
      body: {
        refundId: id(),
        lines: view.invoice.lines.map((l) => ({ lineId: l.lineId })),
        reason: 'Wrong dish',
        cardDone: true,
      },
    })
    const shift = (await manager.call(paymentsApi.till)).shift
    const report = await manager.call(paymentsApi.shiftReport, { params: { id: shift?.id ?? '' } })
    expect(report.givenBack).toMatchObject([{ method: 'card', amountFils: total }])
  })
})

describe('handing the drawer over', () => {
  it('offers only people who may take money in this branch, and takes no other (open fault 323)', async () => {
    await openShift()
    const here = await t.person(company, 'cashier')
    const cook = await t.person(company, 'kitchen')
    const other = await company.owner.call(identityApi.createBranch, {
      body: { name: 'Roof', emirate: 'DXB', venueTypes: ['restaurant'] },
    })
    const away = await company.owner.call(identityApi.createUser, {
      body: {
        name: 'Roof Cashier',
        pin: '5150',
        language: 'en',
        roles: [{ branchId: other.id, builtinRole: 'cashier', roleId: null }],
      },
    })
    const shift = (await manager.call(paymentsApi.till)).shift
    const params = { id: shift?.id ?? '' }
    const counted = await manager.call(paymentsApi.countShift, {
      params,
      body: { notes: [{ fils: 1, count: 20_000 }] },
    })
    const offered = counted.mayTakeOver.map((p) => p.id)
    expect(offered).toContain(here.userId)
    expect(offered).not.toContain(cook.userId)
    expect(offered).not.toContain(away.id)
    await expect(
      manager.call(paymentsApi.closeShift, { params, body: { toSafeFils: 0, handOverTo: away.id } }),
    ).rejects.toMatchObject({ code: 'cannot_take_over' })
  })
})
