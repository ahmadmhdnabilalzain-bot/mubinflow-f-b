import {
  identityApi,
  insightsApi,
  orderingApi,
  paymentsApi,
  purchasingApi,
  stockApi,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu

const notices = async (kind: string) =>
  (await company.owner.call(identityApi.listNotifications, { query: {} })).items.filter(
    (n) => n.kind === kind,
  )

/** Runs what the clock starts. */
const tick = async () => {
  await t.app.worker.runDueSchedules()
  await t.drainEvents()
}

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  await giveTrn(company)
  menu = await seedMenu(t, company)
})
afterAll(() => t.close())

describe('a slow kitchen', () => {
  it('is said once an hour, however many tickets wait', async () => {
    await counterOrder(company.owner, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
    await counterOrder(company.owner, [{ menuItemId: menu.items.latte, qty: 1_000 }])
    await t.drainEvents()
    await tick()
    expect(await notices('insights.late_orders')).toHaveLength(0)
    t.clock.advance({ minutes: 45 })
    await tick()
    t.clock.advance({ minutes: 3 })
    await tick()
    const said = await notices('insights.late_orders')
    expect(said).toHaveLength(1)
    expect(said[0]?.params).toMatchObject({ count: 2 })
  })

  it('stays quiet once the rule is switched off', async () => {
    await company.owner.call(insightsApi.saveAlertRule, {
      params: { kind: 'late_orders' },
      body: { enabled: false, threshold: 15, userId: null },
    })
    t.clock.advance({ hours: 1 })
    await tick()
    expect(await notices('insights.late_orders')).toHaveLength(1)
  })

  it('can be told to one person, who must work here', async () => {
    await expect(
      company.owner.call(insightsApi.saveAlertRule, {
        params: { kind: 'late_orders' },
        body: { enabled: true, threshold: 15, userId: newId() },
      }),
    ).rejects.toMatchObject({ code: 'unknown_person' })
    const waiter = await t.person(company, 'waiter')
    await expect(waiter.call(insightsApi.alertSettings)).rejects.toMatchObject({ status: 403 })
  })
})

describe('a price that went up', () => {
  it('compares with the bill before and says so once', async () => {
    const supplierId = newId()
    const cheese = newId()
    await company.owner.call(purchasingApi.saveSupplier, {
      params: { id: supplierId },
      body: { name: 'Gulf Foods' },
    })
    await company.owner.call(stockApi.saveIngredient, {
      params: { id: cheese },
      body: { name: 'Mozzarella', category: 'dairy', baseUnit: 'g' },
    })
    const bill = async (number: string, netFils: number) => {
      await company.owner.call(purchasingApi.postBill, {
        body: {
          supplierId,
          number,
          date: '2027-01-01',
          receiveNow: true,
          lines: [
            {
              account: 'stock',
              description: 'Cheese',
              ingredientId: cheese,
              qty: 5_000_000,
              netFils,
              vatFils: 0,
            },
          ],
        },
      })
      await t.drainEvents()
    }
    await bill('C-1', 10_000)
    await bill('C-2', 10_500)
    expect(await notices('insights.price_rise')).toHaveLength(0)
    await bill('C-3', 12_600)
    const said = await notices('insights.price_rise')
    expect(said).toHaveLength(1)
    expect(said[0]?.params).toMatchObject({ name: 'Mozzarella', percent: 20 })
  })
})

describe('a dish sold for less than it costs', () => {
  it('is said once a day', async () => {
    const dough = newId()
    const supplierId = newId()
    await company.owner.call(purchasingApi.saveSupplier, {
      params: { id: supplierId },
      body: { name: 'Mill' },
    })
    await company.owner.call(stockApi.saveIngredient, {
      params: { id: dough },
      body: { name: 'Gold flour', category: 'dry', baseUnit: 'g' },
    })
    await company.owner.call(purchasingApi.postBill, {
      body: {
        supplierId,
        number: 'F-1',
        date: '2027-01-01',
        receiveNow: true,
        lines: [
          {
            account: 'stock',
            description: 'Flour',
            ingredientId: dough,
            qty: 100_000,
            netFils: 100_000,
            vatFils: 0,
          },
        ],
      },
    })
    // A hundred grams at ten dirhams a gram, in a pizza sold for forty-five.
    await company.owner.call(stockApi.saveRecipe, {
      params: { kind: 'item', id: menu.items.margherita },
      body: { outputQty: 1_000, lines: [{ ingredientId: dough, qty: 100_000 }] },
    })
    await t.drainEvents()
    await company.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 0 } })
    for (let i = 0; i < 2; i++) {
      const order = await counterOrder(company.owner, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
      await company.owner.call(orderingApi.printBill, { params: { id: order.checkId } })
      await t.drainEvents()
      const due = (await company.owner.call(paymentsApi.check, { params: { id: order.checkId } })).cashDueFils
      await company.owner.call(paymentsApi.pay, {
        params: { id: order.checkId },
        body: { paymentId: newId(), method: 'cash', amountFils: due },
      })
      await t.drainEvents()
    }
    const said = await notices('insights.below_cost')
    expect(said).toHaveLength(1)
    expect(said[0]?.params).toMatchObject({ name: 'Margherita' })
  })
})

describe('many cancellations in a day', () => {
  it('are said once, when they add up past the limit', async () => {
    const cancel = async (menuItemId: string) => {
      const order = await counterOrder(company.owner, [{ menuItemId, qty: 2_000 }])
      await company.owner.call(orderingApi.cancelLine, {
        params: { id: order.order.lines[0]?.id as string },
        body: { reason: 'Mistake', made: false },
      })
      await t.drainEvents()
    }
    // Two lattes are 40 dirhams, two pizzas 90, and the limit is 200.
    await cancel(menu.items.latte)
    await cancel(menu.items.margherita)
    expect(await notices('insights.high_voids')).toHaveLength(0)
    await cancel(menu.items.margherita)
    await cancel(menu.items.margherita)
    const said = await notices('insights.high_voids')
    expect(said).toHaveLength(1)
    expect(said[0]?.params).toMatchObject({ value: '220.00' })
  })
})

describe('a screen that goes silent', () => {
  it('is said once while guests are still being served', async () => {
    const waiter = await t.person(company, 'waiter', { pin: '2468', name: 'Sara' })
    const created = await company.owner.call(identityApi.createDevice, {
      body: { name: 'Front till', kind: 'till' },
    })
    const till = t.anonymous()
    till.deviceToken = (
      await till.call(identityApi.pairDevice, { body: { code: created.pairingCode } })
    ).deviceToken
    till.token = (
      await till.call(identityApi.pinLogin, { body: { userId: waiter.userId, pin: '2468' } })
    ).token
    till.branchId = company.branchId
    await till.call(insightsApi.heartbeat)
    await counterOrder(company.owner, [{ menuItemId: menu.items.latte, qty: 1_000 }])
    await t.drainEvents()
    t.clock.advance({ minutes: 20 })
    await tick()
    expect(await notices('insights.device_offline')).toHaveLength(0)
    t.clock.advance({ minutes: 20 })
    await tick()
    t.clock.advance({ minutes: 10 })
    await tick()
    const said = await notices('insights.device_offline')
    expect(said).toHaveLength(1)
    expect(said[0]?.params).toMatchObject({ name: 'Front till', minutes: 40 })
  })
})

describe('closing time', () => {
  it('writes the day up once, in figures the screens put into words', async () => {
    // The branch closes at 05:00. The next morning in Dubai.
    t.clock.set('2027-01-02T01:10:00Z')
    await tick()
    await tick()
    const said = await notices('insights.summary_profit')
    expect(said).toHaveLength(1)
    // The email carries the figures; a locked screen only the kind of alert.
    expect(said[0]?.params.awayEn).toMatch(/Sales AED [\d,.]+ without VAT and charges, orders: 2\./)
    expect(said[0]?.params.awayAr).toContain('صافي الربح')
    const [summary] = await company.owner.call(insightsApi.summaries, { query: {} })
    expect(summary).toMatchObject({ businessDay: '2027-01-01', orders: 2, voids: 4 })
    expect(summary?.salesFils).toBeGreaterThan(0)
  })
})

describe('the forecast', () => {
  it('expects what the same weekday did before, and does not learn from a public holiday', async () => {
    // Saturday 2 January, an ordinary day. The day before was New Year.
    t.clock.set('2027-01-02T09:00:00Z')
    const order = await counterOrder(company.owner, [{ menuItemId: menu.items.latte, qty: 3_000 }])
    const due = (await company.owner.call(paymentsApi.check, { params: { id: order.checkId } })).cashDueFils
    await company.owner.call(paymentsApi.pay, {
      params: { id: order.checkId },
      body: { paymentId: newId(), method: 'cash', amountFils: due },
    })
    await t.drainEvents()

    t.clock.set('2027-01-08T08:00:00Z')
    const friday = await company.owner.call(insightsApi.forecast, { query: {} })
    expect(friday.days[0]).toMatchObject({ date: '2027-01-08', basedOn: 0, salesFils: 0 })
    expect(friday.days[1]).toMatchObject({ date: '2027-01-09', basedOn: 1 })
    expect(friday.days[1]?.salesFils).toBeGreaterThan(0)
    expect(friday.days).toHaveLength(7)
    expect(friday.lastWeek).toHaveLength(7)
  })
})

describe('fraud signals on bills', () => {
  it('says when one bill is printed again and again, once for that bill', async () => {
    const { checkId } = await counterOrder(company.owner, [{ menuItemId: menu.items.latte, qty: 1_000 }])
    const print = () => company.owner.call(orderingApi.printBill, { params: { id: checkId } })
    await print()
    await print()
    await t.drainEvents()
    expect(await notices('insights.reprints')).toHaveLength(0)
    await print()
    await t.drainEvents()
    await print()
    await t.drainEvents()
    const said = await notices('insights.reprints')
    expect(said).toHaveLength(1)
    expect(said[0]?.params).toMatchObject({ count: 3 })
  })

  it('says when one person gives many discounts in a day', async () => {
    const give = async () => {
      const { order } = await counterOrder(company.owner, [{ menuItemId: menu.items.latte, qty: 1_000 }])
      await company.owner.call(orderingApi.addDiscount, {
        params: { id: order.id },
        body: { kind: 'percent', value: 500, reason: 'Friend' },
      })
    }
    for (let i = 0; i < 4; i++) await give()
    await t.drainEvents()
    expect(await notices('insights.discount_cluster')).toHaveLength(0)
    await give()
    await give()
    await t.drainEvents()
    const said = await notices('insights.discount_cluster')
    expect(said).toHaveLength(1)
    expect(said[0]?.params).toMatchObject({ count: 5 })
  })
})
