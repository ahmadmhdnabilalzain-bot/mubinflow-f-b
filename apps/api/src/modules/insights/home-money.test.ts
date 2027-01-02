import { channelsApi, floorApi, insightsApi, ledgerApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  appInput,
  deliver,
  latte,
  margherita,
  orderMessage,
  seedApp,
} from '../../../test/channels-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

const id = () => crypto.randomUUID()

let t: TestApp

beforeAll(async () => {
  t = await createTestApp()
}, 120_000)
afterAll(() => t.close())

async function venue() {
  t.clock.set('2027-01-08T09:00:00Z')
  const co = await t.company()
  await giveTrn(co)
  const menu = await seedMenu(t, co)
  await co.owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 4, seats: 4 }] } })
  const shift = await co.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 10_000 } })
  return { co, menu, shiftId: shift.id }
}

const pay = async (co: TestCompany, checkId: string) => {
  const check = await co.owner.call(paymentsApi.check, { params: { id: checkId } })
  await co.owner.call(paymentsApi.pay, {
    params: { id: checkId },
    body: { paymentId: id(), method: 'cash', amountFils: check.cashDueFils },
  })
  await t.drainEvents()
}

/** As Home asks in a venue with one branch: with the branch named. */
const home = (co: TestCompany) => co.owner.call(insightsApi.home, { query: { branchId: co.branchId } })

const lateCount = async (co: TestCompany) =>
  (await home(co)).attention.find((a) => a.kind === 'late_orders')?.params.count ?? 0

describe('what the owner’s home page says about money', () => {
  it('shows a drawer with more than expected as its own gain, not as a cost taken from the rent', async () => {
    const { co, menu, shiftId } = await venue()
    const { checkId } = await counterOrder(co.owner, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
    await pay(co, checkId)
    const expected = (await home(co)).drawers?.[0]?.expectedFils as number
    await co.owner.call(paymentsApi.countShift, {
      params: { id: shiftId },
      body: { notes: [{ fils: 1, count: expected + 800 }] },
    })
    await co.owner.call(paymentsApi.closeShift, {
      params: { id: shiftId },
      body: { toSafeFils: 0, reason: 'Found more' },
    })
    await t.drainEvents()
    const { profit } = await home(co)
    expect(profit).toMatchObject({ cashFils: -800, fixedFils: 0 })
    expect(profit?.netFils).toBe(
      (profit?.salesFils ?? 0) - (profit?.foodFils ?? 0) - (profit?.wagesFils ?? 0) + 800,
    )
    const books = await co.owner.call(ledgerApi.profitNow, { query: {} })
    const today = books.periods.find((p) => p.period === 'today')?.current
    expect(today).toMatchObject({ cashFils: -800, otherFils: 0 })
    expect(today?.leftFils).toBe(profit?.netFils)
  })

  it('counts what belongs to no branch in a venue that has only one', async () => {
    const { co } = await venue()
    const accounts = await co.owner.call(ledgerApi.accounts, {})
    const repairs = accounts.find((a) => a.name === 'Repairs and maintenance')
    await co.owner.call(ledgerApi.addExpense, {
      body: {
        date: '2027-01-08',
        accountId: repairs?.id as string,
        grossFils: 5_000,
        vatFils: 0,
        paidFrom: 'bank',
        branchId: null,
      },
    })
    await t.drainEvents()
    expect((await home(co)).profit?.fixedFils).toBe(5_000)
  })

  it('estimates a delivery app’s commission from its agreed rate until a statement says what it took', async () => {
    const { co, menu } = await venue()
    const app = await seedApp(co, { rules: { ...appInput().rules, autoAccept: true, autoHoldNotes: false } })
    expect(await deliver(t, app, orderMessage(t.clock.now(), 'A1', [margherita(menu), latte(menu)]))).toBe(
      200,
    )
    await t.drainEvents()
    const [arrived] = (await co.owner.call(channelsApi.queue)).active
    await co.owner.call(channelsApi.ready, { params: { id: arrived?.id as string } })
    await t.drainEvents()
    const { profit } = await home(co)
    // 25% of AED 65.00.
    expect(profit).toMatchObject({ feesFils: 1_625, feesEstimated: true })
  })

  it('calls a ticket late only while somebody still waits for it', async () => {
    const { co, menu } = await venue()
    const [table] = (await co.owner.call(floorApi.getPlan, {})).tables
    const order = await co.owner.call(orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [table?.id as string], covers: 2 },
    })
    const seated = await co.owner.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: menu.items.margherita, qty: 1_000 }], send: true },
    })
    const counter = await counterOrder(co.owner, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
    // Paid before the kitchen has made it, as at any counter.
    await pay(co, counter.checkId)
    t.clock.advance({ minutes: 60 })
    expect(await lateCount(co)).toBe(2)
    // The table has eaten and paid: nobody waits for its food any more.
    await pay(co, seated.checks[0]?.id as string)
    expect(await lateCount(co)).toBe(1)
    // The next day the kitchen screen no longer shows it, and neither does the figure.
    t.clock.advance({ minutes: 20 * 60 })
    expect(await lateCount(co)).toBe(0)
  })
})
