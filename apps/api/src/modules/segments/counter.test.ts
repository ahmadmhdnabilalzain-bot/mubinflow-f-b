import {
  buffetApi,
  cafeApi,
  canteenApi,
  orderingApi,
  packingApi,
  paymentsApi,
  popupApi,
  stockApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { books, counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

const id = () => crypto.randomUUID()
let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

async function venue(type: 'restaurant' | 'cafe' | 'cloud_kitchen' | 'canteen' | 'food_truck') {
  const co = await t.company({ venueTypes: [type] })
  const menu = await seedMenu(t, co)
  await giveTrn(co)
  await co.owner.call(paymentsApi.openShift, { body: { drawer: 'Till', floatFils: 0 } })
  return { co, menu }
}

const takeCash = async (co: TestCompany, checkId: string) => {
  const due = (await co.owner.call(paymentsApi.check, { params: { id: checkId } })).cashDueFils
  return co.owner.call(paymentsApi.pay, {
    params: { id: checkId },
    body: { paymentId: id(), method: 'cash', amountFils: due },
  })
}

describe('buffet', () => {
  let co: TestCompany
  let menu: SeededMenu
  beforeAll(async () => {
    ;({ co, menu } = await venue('restaurant'))
  })

  it('charges by age, keeps the time and warns once', async () => {
    await expect(
      co.owner.call(buffetApi.seat, { params: { id: id() }, body: { adults: 2 } }),
    ).rejects.toMatchObject({ code: 'buffet_not_set' })
    await co.owner.call(buffetApi.saveRules, {
      body: {
        adultItemId: menu.items.margherita,
        childItemId: menu.items.latte,
        drinksItemId: null,
        childBy: 'age',
        freeUnder: 4,
        childUpTo: 11,
        minutes: 90,
        warnMinutes: 15,
      },
    })
    const sittingId = id()
    const body = { adults: 2, children: [3, 7, 11, 13] }
    const seated = await co.owner.call(buffetApi.seat, { params: { id: sittingId }, body })
    expect((await co.owner.call(buffetApi.seat, { params: { id: sittingId }, body })).orderId).toBe(
      seated.orderId,
    )
    // Three adults (one is 13), two children, one free.
    const check = await co.owner.call(paymentsApi.check, { params: { id: seated.checkId } })
    expect(check.totalFils).toBe(3 * 4_500 + 2 * 2_000)
    let [party] = await co.owner.call(buffetApi.sittings)
    expect(party).toMatchObject({ adults: 3, children: 2, freeChildren: 1, minutesLeft: 90, warn: false })
    t.clock.advance({ minutes: 80 })
    ;[party] = await co.owner.call(buffetApi.sittings)
    expect(party).toMatchObject({ minutesLeft: 10, warn: true })
    await takeCash(co, seated.checkId)
    await t.drainEvents()
    expect(await co.owner.call(buffetApi.sittings)).toEqual([])
    t.clock.set('2027-01-01T08:00:00Z')
  })
})

describe('café', () => {
  it('makes a label for each drink with the name, and drops a cancelled one', async () => {
    const { co, menu } = await venue('cafe')
    const bill = await counterOrder(co.owner, [
      { menuItemId: menu.items.latte, qty: 2_000 },
      { menuItemId: menu.items.margherita, qty: 1_000 },
    ])
    await t.drainEvents()
    let cups = await co.owner.call(cafeApi.cups)
    expect(cups.map((c) => [c.drink, c.index, c.of])).toEqual([
      ['Latte', 1, 2],
      ['Latte', 2, 2],
    ])
    await co.owner.call(cafeApi.nameOrder, { params: { id: bill.order.id }, body: { name: 'Noor' } })
    await co.owner.call(cafeApi.made, { params: { id: cups[0]?.id as string } })
    cups = await co.owner.call(cafeApi.cups)
    expect(cups).toMatchObject([{ name: 'Noor' }])
    const latte = bill.order.lines.find((l) => l.name === 'Latte')
    await co.owner.call(orderingApi.cancelLine, {
      params: { id: latte?.id as string },
      body: { reason: 'Changed mind', made: false },
    })
    await t.drainEvents()
    expect(await co.owner.call(cafeApi.cups)).toEqual([])
  })

  it('books coffee thrown away while setting the grinder, once', async () => {
    const { co } = await venue('cafe')
    const beans = id()
    await co.owner.call(stockApi.saveIngredient, {
      params: { id: beans },
      body: { name: 'Coffee beans', category: 'other', baseUnit: 'g' },
    })
    const entry = id()
    const body = { ingredientId: beans, qty: 54_000, shots: 3 }
    await co.owner.call(cafeApi.calibrate, { params: { id: entry }, body })
    await co.owner.call(cafeApi.calibrate, { params: { id: entry }, body })
    const { today } = await co.owner.call(cafeApi.coffees)
    expect(today).toMatchObject([{ ingredient: 'Coffee beans', qty: 54_000, shots: 3 }])
    const log = await co.owner.call(stockApi.log)
    expect(log.filter((l) => l.kind === 'waste')).toHaveLength(1)
  })
})

describe('cloud kitchen packing', () => {
  it('does not let a bag leave with anything missing', async () => {
    const { co, menu } = await venue('cloud_kitchen')
    await counterOrder(co.owner, [
      { menuItemId: menu.items.margherita, qty: 1_000 },
      { menuItemId: menu.items.latte, qty: 1_000 },
    ])
    await t.drainEvents()
    const [bag] = await co.owner.call(packingApi.bags)
    expect(bag?.lines).toHaveLength(2)
    expect(bag?.lines[0]?.brand).toBeTruthy()
    const bagId = bag?.id as string
    const status = (s: 'ready' | 'handed') =>
      co.owner.call(packingApi.setStatus, { params: { id: bagId }, body: { status: s } })
    await expect(status('ready')).rejects.toMatchObject({ code: 'bag_incomplete' })
    await expect(status('handed')).rejects.toMatchObject({ code: 'bag_incomplete' })
    for (const line of bag?.lines ?? []) {
      await co.owner.call(packingApi.check, {
        params: { id: bagId },
        body: { lineId: line.lineId, checked: true },
      })
    }
    await co.owner.call(packingApi.rider, { params: { id: bagId }, body: { rider: 'Talabat 4821' } })
    await status('ready')
    await status('handed')
    expect(await co.owner.call(packingApi.bags)).toEqual([])
  })
})

describe('canteen', () => {
  it('takes meals from a prepaid balance and from a company account, down to the books', async () => {
    const { co, menu } = await venue('canteen')
    const prepaid = id()
    const company = id()
    const save = (accountId: string, code: string, extra: object) =>
      co.owner.call(canteenApi.saveAccount, {
        params: { id: accountId },
        body: { name: `Person ${code}`, code, kind: 'prepaid', ...extra },
      })
    await save(prepaid, 'E1', {})
    await save(company, 'E2', { kind: 'company', payer: 'Gulf Metals', dailyLimitFils: 5_000 })
    await expect(save(id(), 'E1', {})).rejects.toMatchObject({ code: 'code_taken' })
    await expect(save(id(), 'E3', { kind: 'company' })).rejects.toMatchObject({ code: 'payer_needed' })
    const topId = id()
    const top = { paymentId: topId, method: 'cash' as const, amountFils: 3_000 }
    await co.owner.call(canteenApi.topUp, { params: { id: prepaid }, body: top })
    await co.owner.call(canteenApi.topUp, { params: { id: prepaid }, body: top })

    const meal = async (accountId: string, paymentId = id()) => {
      const bill = await counterOrder(co.owner, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
      const paid = await co.owner.call(canteenApi.payMeal, {
        params: { id: bill.checkId },
        body: { paymentId, accountId },
      })
      return { ...paid, checkId: bill.checkId }
    }
    // 30 dirhams of a 45 dirham meal are on the plan; the rest in cash.
    const first = await meal(prepaid)
    expect(first).toMatchObject({ usedFils: 3_000, openFils: 1_500, balanceFils: 0 })
    await takeCash(co, first.checkId)
    await expect(meal(prepaid)).rejects.toMatchObject({ code: 'nothing_left' })

    // A company account is held to its limit of the day.
    const second = await meal(company)
    expect(second).toMatchObject({ usedFils: 4_500, openFils: 0, balanceFils: 4_500 })
    const third = await meal(company)
    expect(third).toMatchObject({ usedFils: 500, balanceFils: 5_000 })
    await takeCash(co, third.checkId)
    await t.drainEvents()
    let b = await books(co, '2027-01-01')
    expect(b['Owed by account customers']).toBe(5_000)

    const [statement] = await co.owner.call(canteenApi.statements, { query: { month: '2027-01' } })
    expect(statement).toMatchObject({ payer: 'Gulf Metals', totalFils: 5_000 })
    await co.owner.call(canteenApi.billPaid, {
      body: { paymentId: id(), method: 'bank_transfer', amountFils: 5_000, payer: 'Gulf Metals' },
    })
    await t.drainEvents()
    b = await books(co, '2027-01-01')
    expect(b['Owed by account customers'] ?? 0).toBe(0)
    expect(b.Bank).toBe(5_000)
    // Everything put on the prepaid plan was eaten: nothing is still owed to its holder.
    expect(Object.entries(b).filter(([name]) => /credit/i.test(name))).toEqual([])
    expect(Object.values(b).reduce((s, x) => s + x, 0)).toBe(0)
  })
})

describe('unused meal money and the staff list', () => {
  it('goes back the way it came, never more than is left, and once', async () => {
    const { co, menu } = await venue('canteen')
    const account = id()
    await co.owner.call(canteenApi.saveAccount, {
      params: { id: account },
      body: { name: 'Lina', code: 'L1', kind: 'prepaid' },
    })
    const topUp = (amountFils: number) =>
      co.owner.call(canteenApi.topUp, {
        params: { id: account },
        body: { paymentId: id(), method: 'cash', amountFils },
      })
    await topUp(2_000)
    await topUp(5_000)
    const bill = await counterOrder(co.owner, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
    await co.owner.call(canteenApi.payMeal, {
      params: { id: bill.checkId },
      body: { paymentId: id(), accountId: account },
    })
    const back = (amountFils: number, refundId = id()) =>
      co.owner.call(canteenApi.giveBack, {
        params: { id: account },
        body: { refundId, amountFils, reason: 'Leaving' },
      })
    await expect(back(2_501)).rejects.toMatchObject({ code: 'more_than_left' })
    const refundId = id()
    await back(2_500, refundId)
    await back(2_500, refundId)
    const [after] = await co.owner.call(canteenApi.accounts, { query: {} })
    expect(after?.balanceFils).toBe(0)
    await t.drainEvents()
    const b = await books(co, '2027-01-01')
    // 70.00 taken in cash, 45.00 eaten, 25.00 given back: nothing is owed to the holder and the drawer has the meal.
    expect(Object.entries(b).filter(([name]) => /credit/i.test(name))).toEqual([])
    expect(b['Cash in the tills']).toBe(4_500)
    const cashier = await t.person(co, 'cashier')
    await expect(
      cashier.call(canteenApi.giveBack, {
        params: { id: account },
        body: { refundId: id(), amountFils: 1, reason: 'No' },
      }),
    ).rejects.toMatchObject({ code: 'forbidden' })
  })

  it('imports a staff list, all of it or none', async () => {
    const { co } = await venue('canteen')
    const row = (name: string, code: string, payer = '', dailyLimit = '') => ({
      name,
      code,
      payer,
      dailyLimit,
    })
    const send = (rows: ReturnType<typeof row>[]) =>
      co.owner.call(canteenApi.importAccounts, { body: { rows } })
    const bad = await send([
      row('Ali', 'A1'),
      row('', 'A2'),
      row('Sam', 'A1'),
      row('Bo', 'B1', 'Acme', 'ten'),
    ])
    expect(bad.problems.map((p) => [p.row, p.code])).toEqual([
      [2, 'name_needed'],
      [3, 'code_twice'],
      [4, 'bad_amount'],
    ])
    expect(await co.owner.call(canteenApi.accounts, { query: {} })).toEqual([])
    expect(await send([row('Ali', 'A1'), row('Bo', 'B1', 'Acme', '30')])).toMatchObject({
      added: 2,
      changed: 0,
    })
    expect(await send([row('Ali Hassan', 'A1')])).toMatchObject({ added: 0, changed: 1 })
    expect((await send([row('Bo', 'B1')])).problems).toEqual([{ row: 1, code: 'kind_differs' }])
  })
})

describe('food truck', () => {
  it('opens a branch for a day and closes it again', async () => {
    const { co } = await venue('food_truck')
    const popupId = id()
    const body = {
      fromBranchId: co.branchId,
      day: '2027-01-08',
      place: 'Sikka Fair',
      emirate: 'DXB' as const,
    }
    const opened = await co.owner.call(popupApi.open, { params: { id: popupId }, body })
    expect((await co.owner.call(popupApi.open, { params: { id: popupId }, body })).branchRef).toBe(
      opened.branchRef,
    )
    await co.owner.call(popupApi.close, { params: { id: popupId } })
    expect(await co.owner.call(popupApi.list)).toMatchObject([{ open: false, name: 'Sikka Fair 2027-01-08' }])
  })
})

describe('a stall that takes cards only', () => {
  it('refuses cash at the till, and only there', async () => {
    const truck = await t.company({ venueTypes: ['food_truck'] })
    const food = await seedMenu(t, truck)
    await truck.owner.call(popupApi.saveCashless, { body: { on: true } })
    const order = await counterOrder(truck.owner, [{ menuItemId: food.items.latte, qty: 1_000 }])
    await truck.owner.call(paymentsApi.openShift, { body: { drawer: 'Truck', floatFils: 0 } })
    const pay = () =>
      truck.owner.call(paymentsApi.pay, {
        params: { id: order.checkId },
        body: {
          paymentId: crypto.randomUUID(),
          method: 'cash',
          amountFils: order.totalFils,
          tenderedFils: order.totalFils,
        },
      })
    await expect(pay()).rejects.toMatchObject({ code: 'cashless_here' })
    await truck.owner.call(popupApi.saveCashless, { body: { on: false } })
    await expect(pay()).resolves.toMatchObject({ openFils: 0 })
  })
})
