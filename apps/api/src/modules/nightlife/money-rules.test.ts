import { floorApi, nightlifeApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { idChecked } from '../../../test/id-checked.ts'
import { eventBody, seedNightMenu, setUpNights } from '../../../test/night-fixture.ts'

/** The two rules about a night's money that the till has to hold: the minimum spend, and what is given away. */
let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

async function club() {
  t.clock.set('2027-01-01T08:00:00Z')
  const company = await t.company({
    venueTypes: ['nightclub'],
    alcoholLicensed: true,
  })
  const menu = await seedNightMenu(t, company)
  await setUpNights(company, menu.items, { compLimitFils: 20_000 })
  const { owner } = company
  await owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Lounge', count: 3, seats: 6 }] } })
  const table = (await owner.call(floorApi.listTables))[0]?.id ?? ''
  const { id: eventId } = await owner.call(nightlifeApi.createEvent, { body: eventBody() })
  await owner.call(nightlifeApi.publishEvent, { params: { id: eventId } })
  await owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 0 } })
  t.clock.set('2027-01-01T18:00:00Z')
  return { company, menu, owner, table, eventId }
}

/** A VIP table with a minimum of AED 1,200 that has ordered one bottle of AED 800. */
async function shortTable() {
  const c = await club()
  await c.owner.call(nightlifeApi.saveTablePrices, {
    params: { id: c.eventId },
    body: { prices: [{ tableId: c.table, minSpendFils: 120_000, perPerson: false }] },
  })
  const booking = await c.owner.call(nightlifeApi.bookTable, {
    body: { eventId: c.eventId, tableId: c.table, name: 'Layla', covers: 4 },
  })
  const { orderId } = await c.owner.call(nightlifeApi.seatBooking, { params: { id: booking.id } })
  await idChecked(c.owner, orderId)
  await c.owner.call(orderingApi.addLines, {
    params: { id: orderId },
    body: { lines: [{ menuItemId: c.menu.items.bottle, qty: 1_000 }], send: true },
  })
  const check = async () => {
    const order = await c.owner.call(orderingApi.order, { params: { id: orderId } })
    const open = order.checks.find((x) => x.status === 'open')
    if (!open) throw new Error('no open check')
    return open
  }
  const cash = async (fils?: number) => {
    const open = await check()
    return c.owner.call(paymentsApi.pay, {
      params: { id: open.id },
      body: { paymentId: crypto.randomUUID(), method: 'cash', amountFils: fils ?? open.openFils, tipFils: 0 },
    })
  }
  return { ...c, orderId, check, cash }
}

describe('a minimum spend at the till', () => {
  it('stops the money until what is missing is charged', async () => {
    const c = await shortTable()
    const waiter = await t.person(c.company, 'cashier')
    expect(await c.owner.call(nightlifeApi.tillMinimum, { params: { id: c.orderId } })).toMatchObject({
      minSpendFils: 120_000,
      spentFils: 80_000,
      remainingFils: 40_000,
      mustSettle: true,
    })
    await expect(c.cash()).rejects.toMatchObject({ code: 'minimum_short' })
    await expect(c.cash(1_000)).rejects.toMatchObject({ code: 'minimum_short' })
    const open = await c.check()
    await expect(
      c.owner.call(paymentsApi.startCard, {
        params: { id: open.id },
        body: { paymentId: crypto.randomUUID(), amountFils: open.openFils, tipFils: 0 },
      }),
    ).rejects.toMatchObject({ code: 'minimum_short' })

    await waiter.call(nightlifeApi.tillShortfall, { params: { id: c.orderId }, body: { action: 'charge' } })
    expect((await c.check()).openFils).toBe(120_000)
    await expect(c.cash()).resolves.toMatchObject({ openFils: 0 })
  })

  it('is let go only by a manager, who says why', async () => {
    const c = await shortTable()
    const cashier = await t.person(c.company, 'cashier')
    const letGo = (who: typeof c.owner, reason?: string) =>
      who.call(nightlifeApi.tillShortfall, {
        params: { id: c.orderId },
        body: { action: 'waive', ...(reason ? { reason } : {}) },
      })
    await expect(letGo(cashier, 'Regular guest')).rejects.toMatchObject({ status: 403 })
    await expect(letGo(c.owner)).rejects.toMatchObject({ code: 'reason_needed' })
    await letGo(c.owner, 'Regular guest')
    await expect(c.cash()).resolves.toMatchObject({ openFils: 0 })
  })
})

describe('what is given away', () => {
  /** A tab with a bottle of AED 800 and two mojitos of AED 55, and a manager with AED 200 to give. */
  async function tab() {
    const c = await club()
    const manager = await t.person(c.company, 'manager')
    const cashier = await t.person(c.company, 'cashier')
    const { orderId } = await c.owner.call(nightlifeApi.openTab, { body: { name: 'Bar' } })
    await idChecked(c.owner, orderId)
    await c.owner.call(orderingApi.addLines, {
      params: { id: orderId },
      body: {
        lines: [
          { menuItemId: c.menu.items.bottle, qty: 1_000 },
          { menuItemId: c.menu.items.mojito, qty: 1_000 },
          { menuItemId: c.menu.items.latte, qty: 1_000 },
        ],
        send: true,
      },
    })
    const lines = (await c.owner.call(orderingApi.order, { params: { id: orderId } })).lines
    const free = (who: typeof c.owner, index: number | null) =>
      who.call(orderingApi.addDiscount, {
        params: { id: orderId },
        body: { lineId: index === null ? null : lines[index]?.id, kind: 'free', value: 0, reason: 'Gift' },
      })
    const used = async (who: typeof c.owner) => (await who.call(nightlifeApi.compLeft)).usedFils
    const report = async () =>
      (await c.owner.call(nightlifeApi.report, { params: { id: c.eventId } })).compFils
    return { ...c, manager, cashier, orderId, lines, free, used, report }
  }

  it('counts a Free discount against the limit and in the night’s figures', async () => {
    const c = await tab()
    await expect(c.free(c.manager, 0)).rejects.toMatchObject({ code: 'comp_limit' })
    await c.free(c.manager, 1)
    expect(await c.used(c.manager)).toBe(5_500)
    expect(await c.report()).toBe(5_500)
    // Taken back, it is no longer given away.
    const order = await c.owner.call(orderingApi.order, { params: { id: c.orderId } })
    await c.manager.call(orderingApi.removeDiscount, { params: { id: order.discounts[0]?.id ?? '' } })
    expect(await c.used(c.manager)).toBe(0)
    expect(await c.report()).toBe(0)
  })

  it('counts a price brought down, and does not count a comp twice', async () => {
    const c = await tab()
    await c.manager.call(orderingApi.setPrice, {
      params: { id: c.lines[0]?.id ?? '' },
      body: { unitPriceFils: 70_000, reason: 'Gift' },
    })
    expect(await c.used(c.manager)).toBe(10_000)
    await expect(
      c.manager.call(orderingApi.setPrice, {
        params: { id: c.lines[0]?.id ?? '' },
        body: { unitPriceFils: 50_000, reason: 'Gift' },
      }),
    ).rejects.toMatchObject({ code: 'comp_limit' })
    await c.manager.call(nightlifeApi.giveComp, {
      body: { orderId: c.orderId, lineId: c.lines[1]?.id as string, note: 'Birthday' },
    })
    expect(await c.used(c.manager)).toBe(15_500)
    expect(await c.report()).toBe(15_500)
  })

  it('counts the whole bill given free, also what is ordered afterwards', async () => {
    const c = await club()
    const manager = await t.person(c.company, 'manager')
    const { orderId } = await c.owner.call(nightlifeApi.openTab, { body: { name: 'Bar' } })
    const add = (menuItemId: string) =>
      c.owner.call(orderingApi.addLines, {
        params: { id: orderId },
        body: { lines: [{ menuItemId, qty: 1_000 }], send: true },
      })
    await idChecked(c.owner, orderId)
    await add(c.menu.items.mojito)
    await manager.call(orderingApi.addDiscount, {
      params: { id: orderId },
      body: { lineId: null, kind: 'free', value: 0, reason: 'Gift' },
    })
    expect((await manager.call(nightlifeApi.compLeft)).usedFils).toBe(5_500)
    await add(c.menu.items.bottle)
    expect((await manager.call(nightlifeApi.compLeft)).usedFils).toBe(85_500)
  })
})

const DAY_AFTER = '2027-01-02'
/** 05:30 in Dubai the next morning: the night that began on 1 January is over. */
const AFTER_CLOSING = '2027-01-02T01:30:00Z'

/** A tab with two mojitos, and the shift of whoever takes its money. */
async function openedTab(card = false) {
  const c = await club()
  const tab = await c.owner.call(nightlifeApi.openTab, {
    body: { name: 'Samir', ...(card ? { card: { amountFils: 3_000, approvalCode: 'B777' } } : {}) },
  })
  await idChecked(c.owner, tab.orderId)
  await c.owner.call(orderingApi.addLines, {
    params: { id: tab.orderId },
    body: { lines: [{ menuItemId: c.menu.items.mojito, qty: 2_000 }], send: true },
  })
  const row = async () => (await c.owner.call(nightlifeApi.tabs)).find((x) => x.id === tab.id)
  const pay = async () => {
    const order = await c.owner.call(orderingApi.order, { params: { id: tab.orderId } })
    const check = order.checks[0]
    await c.owner.call(paymentsApi.pay, {
      params: { id: check?.id ?? '' },
      body: { paymentId: crypto.randomUUID(), method: 'cash', amountFils: check?.openFils ?? 0, tipFils: 0 },
    })
    await t.drainEvents()
  }
  const closeShift = async (more: { openTabsSeen?: boolean } = {}) => {
    const shift = (await c.owner.call(paymentsApi.till)).shift
    if (!shift) throw new Error('no shift')
    await c.owner.call(paymentsApi.countShift, {
      params: { id: shift.id },
      body: { notes: [{ fils: 1, count: 0 }] },
    })
    return c.owner.call(paymentsApi.closeShift, {
      params: { id: shift.id },
      body: { toSafeFils: 0, reason: 'Counted in the test', ...more },
    })
  }
  const notices = async () =>
    t.as(c.company, (ctx) => ctx.tx.selectFrom('platform.notification').select(['kind', 'params']).execute())
  return { ...c, tab, row, pay, closeShift, notices }
}

describe('a card hold typed by hand', () => {
  it('is said to be unconfirmed, and staff are told what to do on the terminal', async () => {
    const c = await openedTab(true)
    expect(await c.row()).toMatchObject({ holdState: 'held', holdUnconfirmed: true })
    await c.pay()
    expect(await c.notices()).toContainEqual({
      kind: 'nightlife.release_by_hand',
      params: expect.objectContaining({ amountFils: 3_000, code: 'B777' }),
    })
  })

  it('tells them to take the money after a walk-out', async () => {
    const c = await openedTab(true)
    await c.owner.call(nightlifeApi.walkOut, { params: { id: c.tab.id }, body: {} })
    expect(await c.notices()).toContainEqual({
      kind: 'nightlife.take_by_hand',
      params: expect.objectContaining({ amountFils: 3_000, code: 'B777' }),
    })
  })
})

describe('a tab on a table with a minimum spend', () => {
  it('is held to the minimum, and the table is taken', async () => {
    const c = await club()
    await c.owner.call(nightlifeApi.saveTablePrices, {
      params: { id: c.eventId },
      body: { prices: [{ tableId: c.table, minSpendFils: 30_000, perPerson: true }] },
    })
    await expect(
      c.owner.call(nightlifeApi.openTab, { body: { name: 'Nadia', tableId: c.table } }),
    ).rejects.toMatchObject({ code: 'covers_needed' })
    const tab = await c.owner.call(nightlifeApi.openTab, {
      body: { name: 'Nadia', tableId: c.table, covers: 3 },
    })
    expect((await c.owner.call(nightlifeApi.vipBoard, {})).tables[0]?.booking).toMatchObject({
      name: 'Nadia',
      status: 'seated',
      orderId: tab.orderId,
      minSpendFils: 90_000,
    })
  })
})

describe('tabs left open at closing', () => {
  it('are settled, carried over with a reason, or written off before the drawer is closed', async () => {
    const c = await openedTab()
    t.clock.set(AFTER_CLOSING)
    await expect(c.closeShift()).rejects.toMatchObject({ code: 'tabs_open' })
    await c.owner.call(nightlifeApi.keepTab, { params: { id: c.tab.id }, body: { reason: 'Pays tonight' } })
    await expect(c.closeShift()).resolves.toMatchObject({ status: 'closed' })
  })

  it('stand in the night’s own report with what they owe and what their cards hold', async () => {
    const c = await openedTab(true)
    const report = () => c.owner.call(nightlifeApi.report, { params: { id: c.eventId } })
    expect((await report()).openTabs).toEqual([
      { name: 'Samir', openFils: 11_000, holdFils: 3_000, keptReason: null },
    ])
    t.clock.set(AFTER_CLOSING)
    await c.owner.call(nightlifeApi.keepTab, { params: { id: c.tab.id }, body: { reason: 'Pays tonight' } })
    expect((await report()).openTabs).toMatchObject([{ keptReason: 'Pays tonight' }])
    await c.pay()
    expect((await report()).openTabs).toEqual([])
  })

  it('can be written off, which says why and leaves no debt', async () => {
    const c = await openedTab()
    await c.owner.call(nightlifeApi.writeOffTab, { params: { id: c.tab.id }, body: { reason: 'Left' } })
    expect((await c.owner.call(nightlifeApi.tabs)).filter((x) => x.status === 'open')).toEqual([])
    t.clock.set(AFTER_CLOSING)
    await expect(c.closeShift()).resolves.toMatchObject({ status: 'closed' })
  })
})

describe('money taken after closing hour', () => {
  it('belongs to the night whose shift is still open, and its bill to the night it was served', async () => {
    const c = await openedTab()
    t.clock.set(AFTER_CLOSING)
    await c.pay()
    const shift = (await c.owner.call(paymentsApi.till)).shift
    const report = await c.owner.call(paymentsApi.dayReport, { params: { day: '2027-01-01' } })
    expect(report.taken).toMatchObject([{ method: 'cash', amountFils: 11_000 }])
    expect(shift?.businessDay).toBe('2027-01-01')
    expect((await c.owner.call(paymentsApi.dayReport, { params: { day: DAY_AFTER } })).taken).toEqual([])
    const night = await c.owner.call(nightlifeApi.report, { params: { id: c.eventId } })
    expect(night.takingsFils).toBeGreaterThan(0)
  })
})

describe('closing the drawer the same evening', () => {
  it('names the open tabs and held cards, and goes on only after a clear yes', async () => {
    const c = await openedTab(true)
    expect(await c.owner.call(nightlifeApi.tillOpenTabs)).toEqual([
      {
        id: c.tab.id,
        name: 'Samir',
        openFils: 11_000,
        holdFils: 3_000,
        codes: ['B777'],
        lastNight: false,
        keptReason: null,
      },
    ])
    await expect(c.closeShift()).rejects.toMatchObject({ code: 'tabs_tonight' })
    await expect(c.closeShift({ openTabsSeen: true })).resolves.toMatchObject({ status: 'closed' })
  })

  it('does not take a yes for a tab of last night', async () => {
    const c = await openedTab()
    t.clock.set(AFTER_CLOSING)
    await expect(c.closeShift({ openTabsSeen: true })).rejects.toMatchObject({ code: 'tabs_open' })
  })
})

describe('what is to be done on the card terminal', () => {
  const owed = (c: Awaited<ReturnType<typeof openedTab>>) => c.owner.call(nightlifeApi.terminalTasks)

  it('stays on the server until somebody says it is done, whether or not the answer arrived', async () => {
    const c = await openedTab(true)
    // The answer is thrown away, as when the line drops: what is owed is read again.
    await c.owner.call(nightlifeApi.releaseHold, { params: { id: c.tab.id } })
    const [task, ...others] = await owed(c)
    expect(others).toEqual([])
    expect(task).toMatchObject({ action: 'release', name: 'Samir', amountFils: 3_000, code: 'B777' })
    const bar = await t.person(c.company, 'waiter', { branchId: c.company.branchId })
    await bar.call(nightlifeApi.terminalTaskDone, { params: { id: task?.id ?? '' } })
    expect(await owed(c)).toEqual([])
    // Said twice, as when that answer was lost too.
    await bar.call(nightlifeApi.terminalTaskDone, { params: { id: task?.id ?? '' } })
  })

  it('is written down by a walk-out and by paying the bill', async () => {
    const walked = await openedTab(true)
    await walked.owner.call(nightlifeApi.walkOut, { params: { id: walked.tab.id }, body: {} })
    expect(await owed(walked)).toMatchObject([{ action: 'take', amountFils: 3_000, code: 'B777' }])

    const paid = await openedTab(true)
    await paid.pay()
    expect(await owed(paid)).toMatchObject([{ action: 'release', amountFils: 3_000, code: 'B777' }])
  })
})

describe('an empty tab', () => {
  it('can be closed, says to release its card and holds up nothing', async () => {
    const c = await club()
    const tab = await c.owner.call(nightlifeApi.openTab, {
      body: { name: 'Nobody', card: { amountFils: 5_000, approvalCode: 'A1' } },
    })
    const closed = await c.owner.call(nightlifeApi.closeTab, { params: { id: tab.id } })
    expect(closed.byHand).toEqual([{ action: 'release', name: 'Nobody', amountFils: 5_000, code: 'A1' }])
    expect(await c.owner.call(nightlifeApi.tabs)).toEqual([])
    expect(await c.owner.call(nightlifeApi.tillOpenTabs)).toEqual([])
  })

  it('is not closed this way once something was served', async () => {
    const c = await openedTab()
    await expect(c.owner.call(nightlifeApi.closeTab, { params: { id: c.tab.id } })).rejects.toMatchObject({
      code: 'tab_unpaid',
    })
  })
})

describe('a tab moved to another table', () => {
  async function moved() {
    const c = await club()
    const [first, second, third] = (await c.owner.call(floorApi.listTables)).map((x) => x.id) as [
      string,
      string,
      string,
    ]
    // The first and third table have a minimum tonight, the second has none.
    await c.owner.call(nightlifeApi.saveTablePrices, {
      params: { id: c.eventId },
      body: {
        prices: [
          { tableId: first, minSpendFils: 30_000, perPerson: false },
          { tableId: third, minSpendFils: 50_000, perPerson: false },
        ],
      },
    })
    const board = async () =>
      Object.fromEntries(
        (await c.owner.call(nightlifeApi.vipBoard, {})).tables.map((x) => [x.tableId, x.booking]),
      )
    const tab = await c.owner.call(nightlifeApi.openTab, { body: { name: 'Nadia', tableId: first } })
    return { ...c, first, second, third, board, tab }
  }

  it('takes its minimum with it, and leaves the table it left free', async () => {
    const c = await moved()
    const move = (tableId: string) =>
      c.owner.call(nightlifeApi.moveTab, { params: { id: c.tab.id }, body: { tableId } })
    await move(c.second)
    await move(c.third)
    const board = await c.board()
    expect(board[c.first]).toBeNull()
    expect(board[c.third]).toMatchObject({ name: 'Nadia', orderId: c.tab.orderId, minSpendFils: 50_000 })
    // Back to a cheaper table, what was held does not shrink.
    await move(c.first)
    expect((await c.board())[c.first]).toMatchObject({ orderId: c.tab.orderId, minSpendFils: 50_000 })
    expect((await c.board())[c.third]).toBeNull()
  })

  it('follows when a waiter moves the table on the order screen', async () => {
    const c = await moved()
    await c.owner.call(orderingApi.setTables, {
      params: { id: c.tab.orderId },
      body: { tableIds: [c.third] },
    })
    const board = await c.board()
    expect(board[c.first]).toBeNull()
    expect(board[c.third]).toMatchObject({ orderId: c.tab.orderId })
  })
})

describe('a walk-out on a hold typed by hand', () => {
  const detailOf = async (c: Awaited<ReturnType<typeof openedTab>>) =>
    t.as(c.company, (ctx) =>
      ctx.tx.selectFrom('payments.payment').select('detail').where('method', '=', 'card').execute(),
    )

  it('is marked as not confirmed when no code is typed from the terminal', async () => {
    const c = await openedTab(true)
    await c.owner.call(nightlifeApi.walkOut, { params: { id: c.tab.id }, body: {} })
    expect((await detailOf(c))[0]?.detail).toMatch(/^unconfirmed:/)
  })

  it('is not, when the code of the terminal is typed', async () => {
    const c = await openedTab(true)
    await c.owner.call(nightlifeApi.walkOut, { params: { id: c.tab.id }, body: { approvalCode: 'C900' } })
    expect((await detailOf(c))[0]?.detail ?? '').not.toMatch(/unconfirmed/)
  })
})

describe('a tab moved to a table with a minimum for each guest', () => {
  it('asks how many they are, and holds them to it', async () => {
    const c = await club()
    await c.owner.call(nightlifeApi.saveTablePrices, {
      params: { id: c.eventId },
      body: { prices: [{ tableId: c.table, minSpendFils: 25_000, perPerson: true }] },
    })
    const tab = await c.owner.call(nightlifeApi.openTab, { body: { name: 'Samir' } })
    const move = (covers?: number) =>
      c.owner.call(nightlifeApi.moveTab, {
        params: { id: tab.id },
        body: { tableId: c.table, ...(covers ? { covers } : {}) },
      })
    await expect(move()).rejects.toMatchObject({ code: 'covers_needed' })
    await move(4)
    expect(await c.owner.call(nightlifeApi.tillMinimum, { params: { id: tab.orderId } })).toMatchObject({
      minSpendFils: 100_000,
    })
  })
})

describe('a party that paid a deposit and walked out', () => {
  it('owes what is left after it: what the venue already holds is used first', async () => {
    const c = await club()
    await c.owner.call(nightlifeApi.saveTablePrices, {
      params: { id: c.eventId },
      body: { prices: [{ tableId: c.table, minSpendFils: 50_000, perPerson: false }] },
    })
    const booking = await c.owner.call(nightlifeApi.bookTable, {
      body: { eventId: c.eventId, tableId: c.table, name: 'Layla', covers: 4 },
    })
    await c.owner.call(nightlifeApi.bookingDeposit, {
      params: { id: booking.id },
      body: { paymentId: crypto.randomUUID(), method: 'cash', amountFils: 20_000 },
    })
    const tab = await c.owner.call(nightlifeApi.openTab, {
      body: { name: 'Layla', tableId: c.table, card: { amountFils: 30_000, approvalCode: 'D1' } },
    })
    await idChecked(c.owner, tab.orderId)
    await c.owner.call(nightlifeApi.addDrink, {
      params: { id: tab.id },
      body: { menuItemId: c.menu.items.bottle },
    })
    expect((await c.owner.call(nightlifeApi.tabs))[0]).toMatchObject({ depositFils: 20_000 })

    // AED 800: 200 from the deposit, 300 from the card, 300 owed.
    const out = await c.owner.call(nightlifeApi.walkOut, { params: { id: tab.id }, body: {} })
    expect(out).toMatchObject({ capturedFils: 30_000, outstandingFils: 30_000 })
    expect(await c.owner.call(paymentsApi.deposits)).toEqual([])
  })
})

describe('one code of the card machine on two open tabs', () => {
  it('is asked about, and releasing one leaves the money the other still needs', async () => {
    const c = await club()
    const open = (name: string, sameCodeMeant?: boolean) =>
      c.owner.call(nightlifeApi.openTab, {
        body: {
          name,
          card: { amountFils: 30_000, approvalCode: 'S1', ...(sameCodeMeant ? { sameCodeMeant } : {}) },
        },
      })
    const first = await open('Samir')
    await expect(open('Layla')).rejects.toMatchObject({
      code: 'hold_code_in_use',
      details: { name: 'Samir' },
    })
    // Also on a tab that is already open.
    const other = await c.owner.call(nightlifeApi.openTab, { body: { name: 'Omar' } })
    await expect(
      c.owner.call(nightlifeApi.topUpHold, {
        params: { id: other.id },
        body: { amountFils: 20_000, approvalCode: 's1' },
      }),
    ).rejects.toMatchObject({ code: 'hold_code_in_use' })

    // Said to be meant, it stands. Closing that one says nothing about the machine: the money is still needed.
    const second = await open('Layla', true)
    expect(await c.owner.call(nightlifeApi.closeTab, { params: { id: second.id } })).toEqual({ byHand: [] })
    expect(await c.owner.call(nightlifeApi.terminalTasks)).toEqual([])
    // The last tab with it: now it is to be released.
    const last = await c.owner.call(nightlifeApi.closeTab, { params: { id: first.id } })
    expect(last.byHand).toMatchObject([{ action: 'release', code: 'S1', amountFils: 30_000 }])
  })
})
