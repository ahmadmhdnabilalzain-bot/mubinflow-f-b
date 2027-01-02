import {
  catalogApi,
  complianceApi,
  floorApi,
  nightlifeApi,
  orderingApi,
  paymentsApi,
  stockApi,
  taxApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { idChecked } from '../../../test/id-checked.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { eventBody, givePermits, payByCard, seedNightMenu, setUpNights } from '../../../test/night-fixture.ts'
import { books, giveTrn } from '../../../test/payments-fixture.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const PERFORMER = {
  name: 'DJ Noor',
  nameAr: 'دي جي نور',
  passport: 'P1234567',
  nationality: 'Lebanon',
  profession: 'DJ',
}

const CLUB = {
  venueTypes: ['nightclub' as const, 'shisha' as const],
  alcoholLicensed: true,
  shishaLicensed: true,
}

async function club(more: Record<string, unknown> = {}) {
  t.clock.set('2027-01-01T08:00:00Z')
  const company = await t.company({ ...CLUB, ...more })
  const menu = await seedNightMenu(t, company)
  await setUpNights(company, menu.items, { compLimitFils: 12_000, tokenLimit: 3, shishaSeats: 6 })
  await company.owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Lounge', count: 4, seats: 6 }] } })
  const tables = (await company.owner.call(floorApi.listTables)).map((x) => x.id)
  return { company, menu, tables, owner: company.owner }
}

/** A published night tonight, at 22:00 in Dubai. */
async function openNight(c: { company: TestCompany }, more: Record<string, unknown> = {}) {
  const { owner } = c.company
  const { id } = await owner.call(nightlifeApi.createEvent, { body: eventBody(more) })
  await owner.call(nightlifeApi.publishEvent, { params: { id } })
  t.clock.set('2027-01-01T18:00:00Z')
  return id
}

const admit = (company: TestCompany, id: string, more: Record<string, unknown>) =>
  company.owner.call(nightlifeApi.admit, {
    params: { id },
    body: { admissionId: crypto.randomUUID(), people: 1, ...more },
  })

const orderOf = async (company: TestCompany, checkId: string) => {
  const tabs = await company.owner.call(orderingApi.board)
  for (const row of tabs.orders) {
    const order = await company.owner.call(orderingApi.order, { params: { id: row.id } })
    if (order.checks.some((c) => c.id === checkId)) return order
  }
  throw new Error('order not found')
}

describe('publishing a night', () => {
  it('is refused while the DJ or event has no permit', async () => {
    const c = await club()
    const { id } = await c.owner.call(nightlifeApi.createEvent, {
      body: eventBody({ entertainment: true, special: true, name: 'DJ Noor' }),
    })
    await expect(c.owner.call(nightlifeApi.publishEvent, { params: { id } })).rejects.toMatchObject({
      code: 'permit_missing',
    })
    await givePermits(c.company, '2027-01-01', 'DJ Noor')
    // The event permit asks who performs.
    await expect(c.owner.call(nightlifeApi.publishEvent, { params: { id } })).rejects.toMatchObject({
      code: 'performer_missing',
    })
    await c.owner.call(nightlifeApi.addPerformer, { params: { id }, body: PERFORMER })
    await c.owner.call(nightlifeApi.publishEvent, { params: { id } })
    const detail = await c.owner.call(nightlifeApi.event, { params: { id } })
    expect(detail.event.status).toBe('published')
    expect(detail.permits.filter((p) => p.blocks && !p.ready)).toEqual([])

    // Another name needs another permit: back to draft.
    await c.owner.call(nightlifeApi.updateEvent, {
      params: { id },
      body: eventBody({ entertainment: true, special: true, name: 'DJ Someone Else' }),
    })
    expect((await c.owner.call(nightlifeApi.event, { params: { id } })).event.status).toBe('draft')
  })
})

describe('the door', () => {
  it('counts people, keeps to capacity with two doors at once, and takes them back in', async () => {
    const c = await club()
    const id = await openNight(c, { capacity: 3, coverFils: 0, creditFils: 0 })
    const second = await t.person(c.company, 'waiter', { branchId: c.company.branchId })
    const tries = await Promise.allSettled([
      admit(c.company, id, { people: 2, wristband: 'A1' }),
      second.call(nightlifeApi.admit, {
        params: { id },
        body: { admissionId: crypto.randomUUID(), people: 2, wristband: 'A2' },
      }),
    ])
    expect(tries.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const inside = (await c.owner.call(nightlifeApi.doorBoard)).event
    expect(inside?.inside).toBe(2)

    const wristband = tries[0]?.status === 'fulfilled' ? 'A1' : 'A2'
    await expect(admit(c.company, id, { wristband })).rejects.toMatchObject({ code: 'wristband_used' })
    await expect(admit(c.company, id, { wristband, reentry: true })).rejects.toMatchObject({
      code: 'already_inside',
    })
    await c.owner.call(nightlifeApi.exit, {
      params: { id },
      body: { exitId: crypto.randomUUID(), people: 1, wristband },
    })
    await admit(c.company, id, { wristband, reentry: true })
    expect((await c.owner.call(nightlifeApi.doorBoard)).event?.inside).toBe(2)
    await expect(
      c.owner.call(nightlifeApi.exit, { params: { id }, body: { exitId: crypto.randomUUID(), people: 3 } }),
    ).rejects.toMatchObject({ code: 'not_inside' })
  })

  it('lets a double tap in once, and keeps the night after midnight', async () => {
    const c = await club()
    const id = await openNight(c, { coverFils: 0, creditFils: 0 })
    const admissionId = crypto.randomUUID()
    const body = { admissionId, people: 2 }
    await c.owner.call(nightlifeApi.admit, { params: { id }, body })
    await c.owner.call(nightlifeApi.admit, { params: { id }, body })
    // 02:30 on the 2nd in Dubai still belongs to the night of the 1st.
    t.clock.set('2027-01-01T22:30:00Z')
    const board = await c.owner.call(nightlifeApi.doorBoard)
    expect(board.businessDay).toBe('2027-01-01')
    expect(board.event?.inside).toBe(2)
    await admit(c.company, id, { people: 1 })
    t.clock.set('2027-01-02T10:00:00Z')
    await expect(admit(c.company, id, { people: 1 })).rejects.toMatchObject({ code: 'not_tonight' })
  })

  it('follows the guest list: plus-ones, cut-off and a manager past it', async () => {
    const c = await club()
    const id = await openNight(c, { coverFils: 0, creditFils: 0 })
    const promoter = await c.owner.call(nightlifeApi.savePromoter, {
      body: { name: 'Rami', kind: 'promoter', perGuestFils: 2_000, spendBp: 0, active: true },
    })
    const { id: entryId } = await c.owner.call(nightlifeApi.addEntry, {
      params: { id },
      body: {
        kind: 'guest',
        name: 'Layla',
        plusOnes: 2,
        promoterId: promoter.id,
        cutoffAt: '2027-01-01T23:00:00+04:00',
      },
    })
    await admit(c.company, id, { entryId, people: 2 })
    await expect(admit(c.company, id, { entryId, people: 2 })).rejects.toMatchObject({ code: 'list_full' })

    t.clock.set('2027-01-01T19:30:00Z')
    const waiter = await t.person(c.company, 'waiter', { branchId: c.company.branchId })
    await expect(
      waiter.call(nightlifeApi.admit, {
        params: { id },
        body: { admissionId: crypto.randomUUID(), entryId, people: 1 },
      }),
    ).rejects.toMatchObject({ status: 403 })
    await admit(c.company, id, { entryId, people: 1 })

    const report = await c.owner.call(nightlifeApi.report, { params: { id } })
    expect(report.admitted).toBe(3)
    expect(report.promoters).toMatchObject([{ name: 'Rami', guests: 3, commissionFils: 6_000 }])
  })

  it('keeps table prices to what was last saved', async () => {
    const c = await club()
    const id = await openNight(c)
    const save = (tables: string[]) =>
      c.owner.call(nightlifeApi.saveTablePrices, {
        params: { id },
        body: { prices: tables.map((tableId) => ({ tableId, minSpendFils: 10_000, perPerson: false })) },
      })
    await save([c.tables[0] as string, c.tables[1] as string])
    await save([c.tables[1] as string])
    const board = await c.owner.call(nightlifeApi.vipBoard, {})
    expect(board.tables.map((x) => x.tableId)).toEqual([c.tables[1]])
  })

  it('records a refusal, with an ID check when age is the reason', async () => {
    const c = await club()
    const id = await openNight(c)
    await c.owner.call(nightlifeApi.refuse, { params: { id }, body: { people: 2, reason: 'under_age' } })
    await c.owner.call(nightlifeApi.refuse, { params: { id }, body: { people: 1, reason: 'dress_code' } })
    expect((await c.owner.call(nightlifeApi.doorBoard)).refused).toBe(3)
    const { checks } = await c.owner.call(complianceApi.serving)
    expect(checks).toMatchObject([{ outcome: 'refused', reason: 'under_age' }])
    expect((await c.owner.call(nightlifeApi.doorBoard)).minAge).toBe(21)
  })

  it('refuses an admission without an ID only where the venue asks for one', async () => {
    const c = await club()
    const id = await openNight(c, { coverFils: 0, creditFils: 0 })
    await admit(c.company, id, { wristband: 'N1' })
    await setUpNights(c.company, c.menu.items, { requireId: true })
    await expect(admit(c.company, id, {})).rejects.toMatchObject({ code: 'id_required' })
    expect((await c.owner.call(nightlifeApi.doorBoard)).event?.inside).toBe(1)
    await admit(c.company, id, { wristband: 'N2', idDocument: 'passport' })
    await c.owner.call(nightlifeApi.exit, {
      params: { id },
      body: { exitId: crypto.randomUUID(), people: 1, wristband: 'N2' },
    })
    await admit(c.company, id, { wristband: 'N2', reentry: true })
    const { checks } = await c.owner.call(complianceApi.serving)
    expect(checks).toMatchObject([{ outcome: 'passed', document: 'passport' }])
  })

  it('charges the cover on a bill, and gives the credit back at the bar once it is paid', async () => {
    const c = await club()
    const id = await openNight(c)
    const first = await admit(c.company, id, { people: 2, wristband: 'W7' })
    expect(first).toMatchObject({ creditFils: 12_000 })
    const checkId = first.checkId as string
    const board = await c.owner.call(nightlifeApi.doorBoard)
    expect(board.unpaid).toMatchObject([{ checkId, amountFils: 20_000 }])
    const unpaid = await c.owner.call(nightlifeApi.credit, { query: { wristband: 'W7' } })
    expect(unpaid.leftFils).toBe(0)

    const bill = await orderOf(c.company, checkId)
    await payByCard(c.owner, bill.id, checkId)
    await t.drainEvents()
    expect((await c.owner.call(nightlifeApi.doorBoard)).unpaid).toEqual([])
    expect((await c.owner.call(nightlifeApi.credit, { query: { wristband: 'W7' } })).leftFils).toBe(12_000)

    // Two mojitos at AED 55: the credit pays AED 110 of it, AED 10 stays on the wristband.
    const tab = await c.owner.call(nightlifeApi.openTab, { body: { name: 'W7' } })
    await idChecked(c.owner, tab.orderId)
    await c.owner.call(nightlifeApi.addDrink, {
      params: { id: tab.id },
      body: { menuItemId: c.menu.items.mojito },
    })
    await c.owner.call(nightlifeApi.repeatRound, { params: { id: tab.id } })
    const used = await c.owner.call(nightlifeApi.useCredit, {
      params: { id: tab.orderId },
      body: { wristband: 'W7' },
    })
    expect(used).toEqual({ usedFils: 11_000, leftFils: 1_000 })
    const order = await c.owner.call(orderingApi.order, { params: { id: tab.orderId } })
    expect(order.openFils).toBe(0)
  })

  it('keeps entry credit to drinks', async () => {
    const c = await club()
    const id = await openNight(c)
    const first = await admit(c.company, id, { people: 1, wristband: 'F1' })
    const bill = await orderOf(c.company, first.checkId as string)
    await payByCard(c.owner, bill.id, first.checkId as string)
    await t.drainEvents()
    const tab = await c.owner.call(nightlifeApi.openTab, { body: { name: 'F1' } })
    await idChecked(c.owner, tab.orderId)
    await c.owner.call(orderingApi.addLines, {
      params: { id: tab.orderId },
      body: {
        lines: [
          {
            menuItemId: c.menu.items.margherita,
            qty: 1_000,
            options: [{ optionId: c.menu.options.Regular ?? '' }],
          },
        ],
        send: true,
      },
    })
    const spend = () =>
      c.owner.call(nightlifeApi.useCredit, { params: { id: tab.orderId }, body: { wristband: 'F1' } })
    await expect(spend()).rejects.toMatchObject({ code: 'credit_for_drinks' })
    await c.owner.call(nightlifeApi.addDrink, {
      params: { id: tab.id },
      body: { menuItemId: c.menu.items.mojito },
    })
    // AED 55 of drink, AED 60 of credit: the drink is paid, the pizza is not, AED 5 stays on the wristband.
    expect(await spend()).toEqual({ usedFils: 5_500, leftFils: 500 })
  })

  it('sells entry tickets that get in only once paid', async () => {
    const c = await club()
    const planned = await c.owner.call(nightlifeApi.createEvent, { body: eventBody({ ticketed: true }) })
    await expect(
      c.owner.call(nightlifeApi.publishEvent, { params: { id: planned.id } }),
    ).rejects.toMatchObject({ code: 'permit_missing' })
    await c.owner.call(complianceApi.saveAnswers, { body: { answers: { events: true } } })
    const permit = await c.owner.call(complianceApi.addItem, {
      body: { ruleKey: 'ticketing_permit', holderName: 'Friday Night' },
    })
    await c.owner.call(complianceApi.addRecord, {
      params: { id: permit.id },
      body: { expiresOn: '2027-01-01' },
    })
    await c.owner.call(nightlifeApi.publishEvent, { params: { id: planned.id } })
    t.clock.set('2027-01-01T18:00:00Z')
    const id = planned.id
    const ticket = await c.owner.call(nightlifeApi.addEntry, {
      params: { id },
      body: { kind: 'ticket', name: 'Omar', plusOnes: 1 },
    })
    await expect(admit(c.company, id, { entryId: ticket.id, people: 2 })).rejects.toMatchObject({
      code: 'ticket_unpaid',
    })
    const bill = await orderOf(c.company, ticket.checkId as string)
    await payByCard(c.owner, bill.id, ticket.checkId as string)
    await t.drainEvents()
    const inside = await admit(c.company, id, { entryId: ticket.id, people: 2, wristband: 'T1' })
    expect(inside).toMatchObject({ checkId: null, creditFils: 12_000 })

    // A ticket nobody paid for takes its bill with it when it is cancelled.
    const second = await c.owner.call(nightlifeApi.addEntry, {
      params: { id },
      body: { kind: 'ticket', name: 'Changed mind', plusOnes: 0 },
    })
    await c.owner.call(nightlifeApi.cancelEntry, { params: { id: second.id } })
    expect((await c.owner.call(nightlifeApi.doorBoard)).unpaid).toEqual([])
  })
})

describe('VIP tables', () => {
  it('shows what is left of the minimum and charges the shortfall', async () => {
    const c = await club()
    const id = await openNight(c)
    const table = c.tables[0] as string
    await c.owner.call(nightlifeApi.saveTablePrices, {
      params: { id },
      body: { prices: [{ tableId: table, minSpendFils: 30_000, perPerson: true }] },
    })
    const booking = await c.owner.call(nightlifeApi.bookTable, {
      body: { eventId: id, tableId: table, name: 'Khalid', covers: 4 },
    })
    await expect(
      c.owner.call(nightlifeApi.bookTable, {
        body: { eventId: id, tableId: table, name: 'Another', covers: 2 },
      }),
    ).rejects.toMatchObject({ code: 'table_booked' })
    const { orderId } = await c.owner.call(nightlifeApi.seatBooking, { params: { id: booking.id } })
    await idChecked(c.owner, orderId)
    await c.owner.call(orderingApi.addLines, {
      params: { id: orderId },
      body: { lines: [{ menuItemId: c.menu.items.bottle, qty: 1_000 }], send: true },
    })
    expect(await c.owner.call(nightlifeApi.spendMeter, { params: { id: orderId } })).toEqual({
      minSpendFils: 120_000,
      spentFils: 80_000,
      remainingFils: 40_000,
    })

    const waiter = await t.person(c.company, 'waiter', { branchId: c.company.branchId })
    await expect(
      waiter.call(nightlifeApi.shortfall, {
        params: { id: booking.id },
        body: { action: 'waive', reason: 'Regular guest' },
      }),
    ).rejects.toMatchObject({ status: 403 })
    const left = await waiter.call(nightlifeApi.shortfall, {
      params: { id: booking.id },
      body: { action: 'charge' },
    })
    expect(left.remainingFils).toBe(0)
    const board = await c.owner.call(nightlifeApi.vipBoard, {})
    expect(board.tables[0]?.booking).toMatchObject({ shortfall: 'charged', spentFils: 120_000 })

    const order = await c.owner.call(orderingApi.order, { params: { id: orderId } })
    await payByCard(c.owner, orderId, order.checks[0]?.id as string)
    await t.drainEvents()
    expect((await c.owner.call(nightlifeApi.vipBoard, {})).tables[0]?.booking?.status).toBe('closed')
    const { invoices } = { invoices: (await c.owner.call(taxApi.listInvoices, { query: {} })).items }
    expect(invoices).toHaveLength(1)
  })

  /** A party of four with a minimum of AED 1,200 who have had one bottle at AED 800 and been charged the rest. */
  async function chargedTable() {
    const c = await club()
    const id = await openNight(c)
    const table = c.tables[0] as string
    await c.owner.call(nightlifeApi.saveTablePrices, {
      params: { id },
      body: { prices: [{ tableId: table, minSpendFils: 30_000, perPerson: true }] },
    })
    const booking = await c.owner.call(nightlifeApi.bookTable, {
      body: { eventId: id, tableId: table, name: 'Khalid', covers: 4 },
    })
    const { orderId } = await c.owner.call(nightlifeApi.seatBooking, { params: { id: booking.id } })
    await idChecked(c.owner, orderId)
    const bottle = () =>
      c.owner.call(orderingApi.addLines, {
        params: { id: orderId },
        body: { lines: [{ menuItemId: c.menu.items.bottle, qty: 1_000 }], send: true },
      })
    const order = () => c.owner.call(orderingApi.order, { params: { id: orderId } })
    const row = async () => (await c.owner.call(nightlifeApi.vipBoard, {})).tables[0]?.booking
    const charge = () =>
      c.owner.call(nightlifeApi.shortfall, { params: { id: booking.id }, body: { action: 'charge' } })
    const cancelLine = async (menuItemId: string) => {
      const line = (await order()).lines.find((l) => l.menuItemId === menuItemId && l.state === 'sent')
      await c.owner.call(orderingApi.cancelLine, {
        params: { id: line?.id as string },
        body: { reason: 'Mistake', made: false },
      })
    }
    await bottle()
    await charge()
    const topUpItem = (await order()).lines.find((l) => l.menuItemId !== c.menu.items.bottle)?.menuItemId
    return { c, orderId, bottle, order, row, charge, cancelLine, topUpItem: topUpItem as string }
  }

  it('lets the top-up follow what is really spent until the bill is closed', async () => {
    const v = await chargedTable()
    expect((await v.order()).totals.totalFils).toBe(120_000)

    // More is ordered: the top-up goes, and the guest pays for what they had, not more.
    await v.bottle()
    expect((await v.order()).totals.totalFils).toBe(160_000)
    expect(await v.row()).toMatchObject({ spentFils: 160_000, remainingFils: 0, shortfall: 'none' })

    // A bottle is taken back: the top-up is owed again.
    await v.cancelLine(v.c.menu.items.bottle)
    expect((await v.order()).totals.totalFils).toBe(120_000)
    expect(await v.row()).toMatchObject({ remainingFils: 0, shortfall: 'charged' })
  })

  it('can charge a cancelled top-up again, and says so when the party leaves without it', async () => {
    const v = await chargedTable()
    await v.cancelLine(v.topUpItem)
    expect(await v.row()).toMatchObject({ remainingFils: 40_000, shortfall: 'none' })
    await v.charge()
    expect((await v.order()).totals.totalFils).toBe(120_000)
    await v.cancelLine(v.topUpItem)
    const order = await v.order()
    // Where the difference is charged, the money is not taken short of it.
    await expect(payByCard(v.c.owner, v.orderId, order.checks[0]?.id as string)).rejects.toMatchObject({
      code: 'minimum_short',
    })
    // Where staff decide, they may take it, and the owner is told what was missed.
    await setUpNights(v.c.company, v.c.menu.items, { shortfallRule: 'waive' })
    await payByCard(v.c.owner, v.orderId, order.checks[0]?.id as string)
    await t.drainEvents()
    const notices = await t.as(v.c.company, (ctx) =>
      ctx.tx.selectFrom('platform.notification').select('kind').execute(),
    )
    expect(notices.map((n) => n.kind)).toContain('nightlife.shortfall')
  })

  it('keeps the top-up right when the closed bill is opened again', async () => {
    const v = await chargedTable()
    const checkId = (await v.order()).checks[0]?.id as string
    await payByCard(v.c.owner, v.orderId, checkId)
    await t.drainEvents()
    const [paid] = (await v.c.owner.call(paymentsApi.sales, { query: {} })).items
    await v.c.owner.call(paymentsApi.reopen, {
      params: { id: paid?.invoiceId as string },
      body: { reason: 'A bottle was left off' },
    })
    // The bottle counts towards the minimum: the guest owes it, not it and the top-up.
    await v.bottle()
    await t.drainEvents()
    const order = await v.order()
    expect(order.totals.totalFils).toBe(160_000)
    expect(order.openFils).toBe(40_000)
  })
})

describe('bottle service', () => {
  it('sells a package in one go with its mixers, takes stock per bottle and counts it to the minimum', async () => {
    const c = await club()
    const id = await openNight(c)
    const gin = crypto.randomUUID()
    const tonic = crypto.randomUUID()
    for (const [ingredientId, name] of [
      [gin, 'Gin bottle'],
      [tonic, 'Tonic can'],
    ] as const) {
      await c.owner.call(stockApi.saveIngredient, {
        params: { id: ingredientId },
        body: { name, category: 'drinks', baseUnit: 'pc' },
      })
    }
    const recipe = (itemId: string, ingredientId: string) =>
      c.owner.call(stockApi.saveRecipe, {
        params: { kind: 'item', id: itemId },
        body: { outputQty: 1_000, lines: [{ ingredientId, qty: 1_000 }] },
      })
    await recipe(c.menu.items.bottle, gin)
    await recipe(c.menu.items.latte, tonic)

    const brandId = c.menu.brandId
    const { id: packageId } = await c.owner.call(catalogApi.createItem, {
      body: {
        brandId,
        name: 'Gin service',
        nameAr: 'خدمة الجن',
        type: 'alcohol',
        soldBy: 'portion',
        priceFils: 90_000,
        vatCategory: 'S',
        prepArea: 'bar',
        picture: null,
        allergens: [],
        allergensConfirmed: true,
        diets: [],
        tags: [],
        containsAlcohol: true,
        containsPork: false,
        minAge: 21,
        calories: null,
        prepMinutes: null,
        barcode: null,
        sku: null,
        notInBranches: [],
        groupIds: [],
        comboSteps: [
          {
            id: crypto.randomUUID(),
            name: 'Bottle',
            min: 1,
            max: 1,
            choices: [{ itemId: c.menu.items.bottle, surchargeFils: 0 }],
          },
          {
            id: crypto.randomUUID(),
            name: 'Mixers',
            min: 0,
            max: 6,
            choices: [{ itemId: c.menu.items.latte, surchargeFils: 500 }],
          },
        ],
        sectionId: c.menu.sectionId,
      },
    })
    const sold = await c.owner.call(catalogApi.sellableMenu, { query: { channel: 'counter' } })
    const steps = sold.items.find((i) => i.id === packageId)?.comboSteps ?? []
    const choose = (mixers: number) => [
      { stepId: steps[0]?.id as string, menuItemId: c.menu.items.bottle },
      ...Array.from({ length: mixers }, () => ({
        stepId: steps[1]?.id as string,
        menuItemId: c.menu.items.latte,
      })),
    ]

    const table = c.tables[0] as string
    await c.owner.call(nightlifeApi.saveTablePrices, {
      params: { id },
      body: { prices: [{ tableId: table, minSpendFils: 100_000, perPerson: false }] },
    })
    const booking = await c.owner.call(nightlifeApi.bookTable, {
      body: { eventId: id, tableId: table, name: 'Rana', covers: 4 },
    })
    const { orderId } = await c.owner.call(nightlifeApi.seatBooking, { params: { id: booking.id } })
    await idChecked(c.owner, orderId)
    const sell = () =>
      c.owner.call(nightlifeApi.sellPackage, {
        params: { id: orderId },
        body: { menuItemId: packageId, choices: choose(3) },
      })
    // Only what the owner marked as a package.
    await expect(sell()).rejects.toMatchObject({ code: 'not_a_package' })
    await setUpNights(c.company, c.menu.items, { packageItemIds: [packageId] })
    await sell()
    await t.drainEvents()

    // The floor is told to bring it out, once for each bottle sold.
    const calls = await t.as(c.company, (ctx) =>
      ctx.tx.selectFrom('platform.notification').select(['kind', 'params']).execute(),
    )
    expect(calls.filter((n) => n.kind === 'nightlife.bottle')).toHaveLength(1)

    const order = await c.owner.call(orderingApi.order, { params: { id: orderId } })
    expect(order.lines).toMatchObject([{ amountFils: 91_500 }])
    expect(await c.owner.call(nightlifeApi.spendMeter, { params: { id: orderId } })).toMatchObject({
      spentFils: 91_500,
      remainingFils: 8_500,
    })
    const stock = await c.owner.call(stockApi.list)
    expect(stock.find((s) => s.id === gin)?.onHandQty).toBe(-1_000)
    expect(stock.find((s) => s.id === tonic)?.onHandQty).toBe(-3_000)
  })
})

describe('bar tabs', () => {
  it('opens by name or card, moves to a table and lets the card go when paid', async () => {
    const c = await club()
    await openNight(c)
    await expect(
      c.owner.call(nightlifeApi.openTab, { body: { name: 'Sam', card: { amountFils: 50_000 } } }),
    ).rejects.toMatchObject({ code: 'approval_code_required' })
    const tab = await c.owner.call(nightlifeApi.openTab, {
      body: { name: 'Sam', card: { amountFils: 50_000, approvalCode: 'OK1234' } },
    })
    await idChecked(c.owner, tab.orderId)
    await c.owner.call(nightlifeApi.addDrink, {
      params: { id: tab.id },
      body: { menuItemId: c.menu.items.bottle },
    })
    let [row] = await c.owner.call(nightlifeApi.tabs)
    expect(row).toMatchObject({ holdFils: 50_000, overHold: true, totalFils: 80_000 })
    await c.owner.call(nightlifeApi.topUpHold, {
      params: { id: tab.id },
      body: { amountFils: 50_000, approvalCode: 'OK5678' },
    })
    await c.owner.call(nightlifeApi.moveTab, {
      params: { id: tab.id },
      body: { tableId: c.tables[1] as string },
    })
    ;[row] = await c.owner.call(nightlifeApi.tabs)
    expect(row).toMatchObject({ holdFils: 100_000, overHold: false, tableNames: ['2'] })

    const order = await c.owner.call(orderingApi.order, { params: { id: tab.orderId } })
    await payByCard(c.owner, tab.orderId, order.checks[0]?.id as string)
    await t.drainEvents()
    expect(await c.owner.call(nightlifeApi.tabs)).toEqual([])
  })

  const walkedOut = async (card?: number) => {
    const c = await club()
    await giveTrn(c.company)
    const id = await openNight(c)
    const tab = await c.owner.call(nightlifeApi.openTab, {
      body: {
        name: 'Gone',
        tableId: c.tables[2],
        ...(card ? { card: { amountFils: card, approvalCode: 'OK9' } } : {}),
      },
    })
    await idChecked(c.owner, tab.orderId)
    await c.owner.call(nightlifeApi.addDrink, {
      params: { id: tab.id },
      body: { menuItemId: c.menu.items.bottle },
    })
    const order = () => c.owner.call(orderingApi.order, { params: { id: tab.orderId } })
    const walkOut = () => c.owner.call(nightlifeApi.walkOut, { params: { id: tab.id }, body: {} })
    return { ...c, eventId: id, tab, order, walkOut }
  }
  const account = async (company: TestCompany) => {
    await t.drainEvents()
    const accounts = await books(company, '2027-01-01')
    expect(Object.values(accounts).reduce((s, fils) => s + fils, 0)).toBe(0)
    return (name: string) => accounts[name] ?? 0
  }
  // 5% inside AED 800.
  const VAT = 3_810

  it('invoices a walk-out in full with its VAT, and writes the rest off as a loss', async () => {
    const c = await walkedOut(30_000)
    const waiter = await t.person(c.company, 'waiter', { branchId: c.company.branchId })
    await expect(
      waiter.call(nightlifeApi.walkOut, { params: { id: c.tab.id }, body: {} }),
    ).rejects.toMatchObject({ status: 403 })
    expect(await c.walkOut()).toMatchObject({ capturedFils: 30_000, outstandingFils: 50_000 })
    const order = await c.order()
    expect(order).toMatchObject({ status: 'closed', openFils: 0, discounts: [] })
    expect(order.totals).toMatchObject({ totalFils: 80_000, vatFils: VAT })
    let acc = await account(c.company)
    expect(acc('VAT collected on sales')).toBe(-VAT)
    expect(acc('Owed by account customers')).toBe(50_000)

    await c.owner.call(nightlifeApi.writeOff, { params: { id: c.tab.id } })
    await expect(c.owner.call(nightlifeApi.writeOff, { params: { id: c.tab.id } })).rejects.toMatchObject({
      code: 'tab_not_walked_out',
    })
    acc = await account(c.company)
    // Sales and VAT as invoiced; the debt is gone and shows as a cost.
    expect(acc('VAT collected on sales')).toBe(-VAT)
    expect(acc('Owed by account customers')).toBe(0)
    expect(acc('Bills never paid (bad debts)')).toBe(50_000)
    const vat = await c.owner.call(taxApi.vatReturn, { query: { from: '2027-01-01', to: '2027-03-31' } })
    const dubai = vat.boxes.find((b) => b.box === '1b')
    expect(dubai).toMatchObject({ amountFils: 80_000 - VAT, vatFils: VAT, adjustmentFils: 0 })
    expect(await c.owner.call(nightlifeApi.tabs)).toEqual([])
    // Relief is off unless somebody chose it.
    expect(await c.owner.call(nightlifeApi.vatRelief)).toEqual([])
  })

  it('lists a write-off for VAT relief only when chosen, and after six months once the guest is told', async () => {
    const c = await walkedOut()
    await setUpNights(c.company, c.menu.items, { walkOutVatRelief: true })
    await c.walkOut()
    await c.owner.call(nightlifeApi.writeOff, { params: { id: c.tab.id } })
    const [item] = await c.owner.call(nightlifeApi.vatRelief)
    expect(item).toMatchObject({ amountFils: 80_000, vatFils: VAT, from: '2027-07-02', ready: false })
    await c.owner.call(nightlifeApi.debtorTold, { params: { id: item?.id as string } })
    expect((await c.owner.call(nightlifeApi.vatRelief))[0]).toMatchObject({ ready: false })
  })

  it('takes the money when the guest comes back, once', async () => {
    const c = await walkedOut()
    await c.walkOut()
    expect((await c.owner.call(nightlifeApi.report, { params: { id: c.eventId } })).walkoutFils).toBe(80_000)
    const paymentId = crypto.randomUUID()
    await c.owner.call(nightlifeApi.collectDebt, {
      params: { id: c.tab.id },
      body: { paymentId, method: 'card' },
    })
    await expect(
      c.owner.call(nightlifeApi.collectDebt, {
        params: { id: c.tab.id },
        body: { paymentId, method: 'card' },
      }),
    ).rejects.toMatchObject({ code: 'tab_not_walked_out' })
    const acc = await account(c.company)
    expect(acc('Owed by account customers')).toBe(0)
    expect(acc('Card payments on the way to the bank')).toBe(80_000)
    expect((await c.owner.call(nightlifeApi.report, { params: { id: c.eventId } })).walkoutFils).toBe(0)
  })

  /** Two bottles served, AED 300 held on the card, and the guest gone. */
  const twoBottles = async () => {
    const c = await walkedOut(30_000)
    await c.owner.call(nightlifeApi.addDrink, {
      params: { id: c.tab.id },
      body: { menuItemId: c.menu.items.bottle },
    })
    await c.walkOut()
    await t.drainEvents()
    const { items } = await c.owner.call(taxApi.listInvoices, { query: {} })
    const invoiceId = items[0]?.id ?? ''
    const { invoice } = await c.owner.call(taxApi.getInvoice, { params: { id: invoiceId } })
    const credit = (lineIds: string[] | null, refundId: string = crypto.randomUUID()) =>
      c.owner.call(paymentsApi.creditInvoice, {
        params: { id: invoiceId },
        body: {
          refundId,
          reason: 'Never served',
          lines: lineIds?.map((lineId) => ({ lineId })) ?? null,
        },
      })
    const walkouts = async () =>
      (await c.owner.call(nightlifeApi.report, { params: { id: c.eventId } })).walkoutFils
    return { ...c, lines: invoice.lines.map((l) => l.lineId), credit, walkouts }
  }

  it('takes a wrong bottle off a walk-out: the credit note and the debt move together', async () => {
    const c = await twoBottles()
    const refundId = crypto.randomUUID()
    expect(await c.credit([c.lines[0] as string], refundId)).toMatchObject({ owedFils: 0 })
    // Sent again: the debt comes down once.
    await c.credit([c.lines[0] as string], refundId)
    expect(await c.walkouts()).toBe(50_000)
    let acc = await account(c.company)
    expect(acc('Owed by account customers')).toBe(50_000)
    // AED 76.19 was inside two bottles and the credit note takes 38.10 of it back.
    expect(acc('VAT collected on sales')).toBe(-3_809)
    expect(await c.owner.call(nightlifeApi.tabs)).toMatchObject([
      { status: 'walked_out', walkoutFils: 50_000 },
    ])
    // What is left is collected as before.
    await c.owner.call(nightlifeApi.collectDebt, {
      params: { id: c.tab.id },
      body: { paymentId: crypto.randomUUID(), method: 'card' },
    })
    acc = await account(c.company)
    expect(acc('Owed by account customers')).toBe(0)
    expect(acc('Card payments on the way to the bank')).toBe(80_000)
  })

  it('cancels the debt when the whole walk-out bill was wrong, and owes back what the card paid', async () => {
    const c = await twoBottles()
    expect(await c.credit(null)).toMatchObject({ owedFils: 30_000 })
    const acc = await account(c.company)
    expect(acc('Owed by account customers')).toBe(0)
    expect(acc('VAT collected on sales')).toBe(0)
    expect(await c.walkouts()).toBe(0)
    expect(await c.owner.call(nightlifeApi.tabs)).toEqual([])
    await expect(c.owner.call(nightlifeApi.writeOff, { params: { id: c.tab.id } })).rejects.toMatchObject({
      code: 'tab_not_walked_out',
    })
  })

  it('moves the debt too when the money is given back at the till', async () => {
    const c = await twoBottles()
    await c.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 0 } })
    const { items } = await c.owner.call(taxApi.listInvoices, { query: {} })
    await c.owner.call(paymentsApi.refund, {
      params: { id: items[0]?.id ?? '' },
      body: {
        refundId: crypto.randomUUID(),
        reason: 'Never served',
        lines: [{ lineId: c.lines[0] as string }],
      },
    })
    expect(await c.walkouts()).toBe(50_000)
    expect((await account(c.company))('Owed by account customers')).toBe(50_000)
  })

  it('does not credit a walk-out whose debt is already paid or written off', async () => {
    const c = await twoBottles()
    await c.owner.call(nightlifeApi.writeOff, { params: { id: c.tab.id } })
    await expect(c.credit(null)).rejects.toMatchObject({ code: 'walk_out_closed' })
  })

  it('does not open a walked-out bill again: the debt follows its invoice', async () => {
    const c = await walkedOut(30_000)
    await c.walkOut()
    await t.drainEvents()
    const [paid] = (await c.owner.call(paymentsApi.sales, { query: {} })).items
    await expect(
      c.owner.call(paymentsApi.reopen, {
        params: { id: paid?.invoiceId as string },
        body: { reason: 'Wrong bottle' },
      }),
    ).rejects.toMatchObject({ code: 'walked_out_bill' })
  })

  it('does not charge for what was typed in and never served', async () => {
    const c = await walkedOut()
    await c.owner.call(orderingApi.addLines, {
      params: { id: c.tab.orderId },
      body: { lines: [{ menuItemId: c.menu.items.mojito, qty: 1_000 }] },
    })
    expect((await c.walkOut()).outstandingFils).toBe(80_000)
  })
})

describe('what bar staff must not lose', () => {
  it('keeps every approval code of a card held twice, and uses them in turn on a walk-out', async () => {
    const c = await club()
    await openNight(c)
    const tab = await c.owner.call(nightlifeApi.openTab, {
      body: { name: 'Omar', card: { amountFils: 3_000, approvalCode: 'AB1' } },
    })
    await c.owner.call(nightlifeApi.topUpHold, {
      params: { id: tab.id },
      body: { amountFils: 4_000, approvalCode: 'CD2' },
    })
    const row = async () => (await c.owner.call(nightlifeApi.tabs)).find((x) => x.id === tab.id)
    expect(await row()).toMatchObject({
      holdFils: 7_000,
      holds: [
        { ref: 'AB1', amountFils: 3_000 },
        { ref: 'CD2', amountFils: 4_000 },
      ],
    })
    await idChecked(c.owner, tab.orderId)
    await c.owner.call(nightlifeApi.addDrink, {
      params: { id: tab.id },
      body: { menuItemId: c.menu.items.mojito },
    })
    await c.owner.call(nightlifeApi.walkOut, { params: { id: tab.id }, body: {} })
    // 55.00 is owed: 30.00 comes from the first code and 25.00 from the second.
    const slips = await t.as(c.company, (ctx) =>
      ctx.tx
        .selectFrom('payments.payment')
        .select(['amountFils', 'providerRef'])
        .orderBy('amountFils')
        .execute(),
    )
    expect(slips).toMatchObject([
      { amountFils: 2_500, providerRef: 'CD2' },
      { amountFils: 3_000, providerRef: 'AB1' },
    ])
  })
})

describe('the ID question on a night', () => {
  const pourOn = (c: Awaited<ReturnType<typeof club>>, tabId: string) =>
    c.owner.call(nightlifeApi.addDrink, { params: { id: tabId }, body: { menuItemId: c.menu.items.mojito } })
  const idLog = async (c: Awaited<ReturnType<typeof club>>) =>
    (await c.owner.call(complianceApi.serving)).checks

  it('is not asked again at the bar for a wristband the door saw an ID for, and the log keeps one check', async () => {
    const c = await club()
    const id = await openNight(c, { coverFils: 0, creditFils: 0 })
    const doorman = await t.person(c.company, 'waiter', { branchId: c.company.branchId, name: 'Samir' })
    await doorman.call(nightlifeApi.admit, {
      params: { id },
      body: { admissionId: crypto.randomUUID(), people: 1, wristband: 'Y1', idDocument: 'passport' },
    })
    const tab = await c.owner.call(nightlifeApi.openTab, { body: { wristband: 'Y1' } })
    await pourOn(c, tab.id)
    await c.owner.call(nightlifeApi.repeatRound, { params: { id: tab.id } })
    const order = await c.owner.call(orderingApi.order, { params: { id: tab.orderId } })
    expect(order).toMatchObject({ idCheckedAge: 21 })
    expect(order.lines).toHaveLength(2)
    expect(await idLog(c)).toMatchObject([{ outcome: 'passed', document: 'passport', userName: 'Samir' }])
  })

  it('is still asked for a group on one wristband, a wristband with no ID, and a table linked later', async () => {
    const c = await club()
    const id = await openNight(c, { coverFils: 0, creditFils: 0 })
    await admit(c.company, id, { people: 3, wristband: 'G1', idDocument: 'emirates_id' })
    await admit(c.company, id, { people: 1, wristband: 'N1' })
    for (const wristband of ['G1', 'N1']) {
      const tab = await c.owner.call(nightlifeApi.openTab, { body: { wristband } })
      await expect(pourOn(c, tab.id)).rejects.toMatchObject({ code: 'id_check' })
    }
    await admit(c.company, id, { people: 1, wristband: 'Y2', idDocument: 'gcc_id' })
    const tab = await c.owner.call(nightlifeApi.openTab, { body: { name: 'Later' } })
    await expect(pourOn(c, tab.id)).rejects.toMatchObject({ code: 'id_check' })
    expect(
      await c.owner.call(nightlifeApi.linkWristband, {
        params: { id: tab.orderId },
        body: { wristband: 'Y2' },
      }),
    ).toMatchObject({ checkedBy: 'Owner' })
    await pourOn(c, tab.id)
  })

  it('stops a bottle package until it is answered', async () => {
    const c = await club()
    await openNight(c)
    const { id: packageId } = await c.owner.call(catalogApi.createItem, {
      body: {
        brandId: c.menu.brandId,
        name: 'House service',
        nameAr: 'خدمة المكان',
        type: 'alcohol',
        soldBy: 'portion',
        priceFils: 90_000,
        vatCategory: 'S',
        prepArea: 'bar',
        picture: null,
        allergens: [],
        allergensConfirmed: true,
        diets: [],
        tags: [],
        containsAlcohol: true,
        containsPork: false,
        minAge: 21,
        calories: null,
        prepMinutes: null,
        barcode: null,
        sku: null,
        notInBranches: [],
        groupIds: [],
        comboSteps: [],
        sectionId: c.menu.sectionId,
      },
    })
    await setUpNights(c.company, c.menu.items, { packageItemIds: [packageId] })
    const tab = await c.owner.call(nightlifeApi.openTab, { body: { name: 'Table two' } })
    const sell = () =>
      c.owner.call(nightlifeApi.sellPackage, {
        params: { id: tab.orderId },
        body: { menuItemId: packageId, choices: [] },
      })
    await expect(sell()).rejects.toMatchObject({ code: 'id_check' })
    await idChecked(c.owner, tab.orderId)
    await sell()

    // "The same again", and a package added on the order's own screen, are carried out like the first.
    await c.owner.call(nightlifeApi.repeatRound, { params: { id: tab.id } })
    await c.owner.call(orderingApi.addLines, {
      params: { id: tab.orderId },
      body: { lines: [{ menuItemId: packageId, qty: 2_000 }], send: true },
    })
    const runs = await c.owner.call(nightlifeApi.bottleRuns)
    expect(runs).toHaveLength(3)
    const event = await c.owner.call(nightlifeApi.events)
    const report = await c.owner.call(nightlifeApi.report, { params: { id: event[0]?.id as string } })
    expect(report.bottles.sold).toBe(4)
  })
})

describe('drink prices for one night', () => {
  it('hold from the evening past midnight, and not on the next night', async () => {
    const c = await club()
    await openNight(c)
    await c.owner.call(catalogApi.savePriceRule, {
      params: { id: crypto.randomUUID() },
      body: {
        name: 'New Year bar',
        nameAr: null,
        itemIds: [c.menu.items.mojito],
        sectionIds: [],
        itemTypes: [],
        branchIds: null,
        channels: [],
        schedule: { days: [], from: '20:00', to: '04:00', startsOn: '2027-01-01', endsOn: '2027-01-01' },
        kind: 'fixed',
        value: 7_000,
        priority: 10,
      },
    })
    const priceAt = async (iso: string) => {
      t.clock.set(iso)
      const tab = await c.owner.call(nightlifeApi.openTab, { body: { name: iso } })
      await idChecked(c.owner, tab.orderId)
      await c.owner.call(nightlifeApi.addDrink, {
        params: { id: tab.id },
        body: { menuItemId: c.menu.items.mojito },
      })
      return (await c.owner.call(orderingApi.order, { params: { id: tab.orderId } })).totals.totalFils
    }
    expect(await priceAt('2027-01-01T18:00:00Z')).toBe(7_000)
    expect(await priceAt('2027-01-01T23:00:00Z')).toBe(7_000)
    expect(await priceAt('2027-01-02T18:00:00Z')).toBe(5_500)
  })
})

describe('comps and tokens', () => {
  it('stops a manager at their nightly limit and takes a token once', async () => {
    const c = await club()
    await openNight(c)
    const manager = await t.person(c.company, 'manager', { branchId: c.company.branchId })
    const tab = await c.owner.call(nightlifeApi.openTab, { body: { name: 'Friends' } })
    await idChecked(c.owner, tab.orderId)
    const drink = () =>
      c.owner.call(nightlifeApi.addDrink, {
        params: { id: tab.id },
        body: { menuItemId: c.menu.items.mojito },
      })
    for (let i = 0; i < 4; i++) await drink()
    const lines = (await c.owner.call(orderingApi.order, { params: { id: tab.orderId } })).lines
    const comp = (i: number) =>
      manager.call(nightlifeApi.giveComp, {
        body: { orderId: tab.orderId, lineId: lines[i]?.id as string, note: 'Birthday' },
      })
    await comp(0)
    await comp(1)
    await expect(comp(2)).rejects.toMatchObject({ code: 'comp_limit' })
    await expect(comp(0)).rejects.toMatchObject({ code: 'already_free' })
    expect(await manager.call(nightlifeApi.compLeft)).toMatchObject({ usedFils: 11_000, limitFils: 12_000 })

    // A token spends its maker's money limit, so another manager, with theirs untouched, makes these.
    const maker = await t.person(c.company, 'manager', { branchId: c.company.branchId })
    const { codes } = await maker.call(nightlifeApi.issueTokens, { body: { count: 3 } })
    await expect(maker.call(nightlifeApi.issueTokens, { body: { count: 1 } })).rejects.toMatchObject({
      code: 'token_limit',
    })
    const waiter = await t.person(c.company, 'waiter', { branchId: c.company.branchId })
    const use = (line: number, code: string) =>
      waiter.call(nightlifeApi.redeemToken, {
        body: { orderId: tab.orderId, lineId: lines[line]?.id as string, code },
      })
    await use(2, codes[0] as string)
    await expect(use(3, codes[0] as string)).rejects.toMatchObject({ code: 'token_used' })
    await expect(
      waiter.call(nightlifeApi.giveComp, {
        body: { orderId: tab.orderId, lineId: lines[3]?.id as string, note: 'x' },
      }),
    ).rejects.toMatchObject({ status: 403 })
    const order = await c.owner.call(orderingApi.order, { params: { id: tab.orderId } })
    expect(order.openFils).toBe(5_500)
  })

  it('gives entry credit back when what it paid for is given free or taken back', async () => {
    const c = await club()
    const id = await openNight(c)
    const first = await admit(c.company, id, { people: 2, wristband: 'W7' })
    const door = await orderOf(c.company, first.checkId as string)
    await payByCard(c.owner, door.id, first.checkId as string)
    await t.drainEvents()
    const manager = await t.person(c.company, 'manager', { branchId: c.company.branchId })
    const tab = await c.owner.call(nightlifeApi.openTab, { body: { name: 'W7' } })
    await idChecked(c.owner, tab.orderId)
    await c.owner.call(nightlifeApi.addDrink, {
      params: { id: tab.id },
      body: { menuItemId: c.menu.items.mojito },
    })
    await c.owner.call(nightlifeApi.repeatRound, { params: { id: tab.id } })
    await c.owner.call(nightlifeApi.useCredit, { params: { id: tab.orderId }, body: { wristband: 'W7' } })
    const order = () => c.owner.call(orderingApi.order, { params: { id: tab.orderId } })
    const left = async () =>
      (await c.owner.call(nightlifeApi.credit, { query: { wristband: 'W7' } })).leftFils
    const lines = (await order()).lines

    await manager.call(nightlifeApi.giveComp, {
      body: { orderId: tab.orderId, lineId: lines[0]?.id as string, note: 'Birthday' },
    })
    // The whole drink was given away, and the guest has their credit for it back.
    expect(await manager.call(nightlifeApi.compLeft)).toMatchObject({ usedFils: 5_500 })
    expect(await left()).toBe(6_500)
    expect((await order()).openFils).toBe(0)

    // A drink that is cancelled gives its credit back too.
    await c.owner.call(orderingApi.cancelLine, {
      params: { id: lines[1]?.id as string },
      body: { reason: 'Mistake', made: false },
    })
    expect(await left()).toBe(12_000)
    expect((await order()).openFils).toBe(0)
  })
})

describe('what a token and a cover are good for', () => {
  it('takes a token for one drink, not for a bottle or several at once', async () => {
    const c = await club()
    await openNight(c)
    const { orderId, id: tabId } = await c.owner.call(nightlifeApi.openTab, { body: { name: 'Table' } })
    await idChecked(c.owner, orderId)
    await c.owner.call(orderingApi.addLines, {
      params: { id: orderId },
      body: {
        lines: [
          { menuItemId: c.menu.items.bottle, qty: 1_000 },
          { menuItemId: c.menu.items.mojito, qty: 3_000 },
        ],
        send: true,
      },
    })
    await c.owner.call(nightlifeApi.addDrink, {
      params: { id: tabId },
      body: { menuItemId: c.menu.items.mojito },
    })
    const { codes } = await c.owner.call(nightlifeApi.issueTokens, { body: { count: 1 } })
    const lines = (await c.owner.call(orderingApi.order, { params: { id: orderId } })).lines
    const use = (line: number) =>
      c.owner.call(nightlifeApi.redeemToken, {
        body: { orderId, lineId: lines[line]?.id as string, code: codes[0] as string },
      })
    await expect(use(0)).rejects.toMatchObject({ code: 'token_too_dear' })
    await expect(use(1)).rejects.toMatchObject({ code: 'token_one_drink' })
    await use(2)
  })

  it('holds a token to the money limit of the manager who made it, like a comp', async () => {
    const c = await club()
    await openNight(c)
    await setUpNights(c.company, c.menu.items, { compLimitFils: 8_000, tokenLimit: 5 })
    const manager = await t.person(c.company, 'manager', { branchId: c.company.branchId })
    const { orderId, id } = await c.owner.call(nightlifeApi.openTab, { body: { name: 'Friends' } })
    await idChecked(c.owner, orderId)
    for (let i = 0; i < 2; i++) {
      await c.owner.call(nightlifeApi.addDrink, { params: { id }, body: { menuItemId: c.menu.items.mojito } })
    }
    const lines = (await c.owner.call(orderingApi.order, { params: { id: orderId } })).lines
    const { codes } = await manager.call(nightlifeApi.issueTokens, { body: { count: 1 } })
    await manager.call(nightlifeApi.giveComp, {
      body: { orderId, lineId: lines[0]?.id as string, note: 'Birthday' },
    })
    // 55.00 of 80.00 is gone: the token cannot give another 55.00 away in the manager's name.
    await expect(
      c.owner.call(nightlifeApi.redeemToken, {
        body: { orderId, lineId: lines[1]?.id as string, code: codes[0] as string },
      }),
    ).rejects.toMatchObject({ code: 'comp_limit' })
    await setUpNights(c.company, c.menu.items, { compLimitFils: 12_000, tokenLimit: 5 })
    await c.owner.call(nightlifeApi.redeemToken, {
      body: { orderId, lineId: lines[1]?.id as string, code: codes[0] as string },
    })
    // What the token gave away counts as the manager's.
    expect(await manager.call(nightlifeApi.compLeft)).toMatchObject({ usedFils: 11_000 })
  })

  it('asks for a wristband where the cover carries drink credit, so the credit is not lost', async () => {
    const c = await club()
    const id = await openNight(c)
    await expect(admit(c.company, id, { people: 2 })).rejects.toMatchObject({ code: 'wristband_needed' })
    expect((await c.owner.call(nightlifeApi.doorBoard)).event?.inside).toBe(0)
    expect(await admit(c.company, id, { people: 2, wristband: 'K1' })).toMatchObject({ creditFils: 12_000 })
  })
})

describe('shisha', () => {
  it('keeps to the seats of the permit and says when coal is due', async () => {
    const c = await club()
    await openNight(c)
    const start = (seats: number, more: Record<string, unknown> = {}) =>
      c.owner.call(nightlifeApi.startShisha, {
        body: { label: 'T1', flavour: 'Mint', seats, ageChecked: true, ...more },
      })
    await expect(start(2, { ageChecked: false })).rejects.toMatchObject({ code: 'age_not_checked' })
    const first = await start(4)
    await expect(start(3)).rejects.toMatchObject({ code: 'no_seats_left' })
    t.clock.advance({ minutes: 21 })
    let board = await c.owner.call(nightlifeApi.shishaBoard)
    expect(board.sessions).toMatchObject([{ coalDue: true, overTime: false, coalRounds: 0 }])
    await c.owner.call(nightlifeApi.coalDone, { params: { id: first.id } })
    board = await c.owner.call(nightlifeApi.shishaBoard)
    expect(board.sessions).toMatchObject([{ coalDue: false, coalRounds: 1 }])
    await c.owner.call(nightlifeApi.endShisha, { params: { id: first.id }, body: {} })
    expect((await c.owner.call(nightlifeApi.shishaBoard)).seatsUsed).toBe(0)
  })

  it('holds a deposit for the pipe and gives it back, or keeps it as a sale, to the fil', async () => {
    const c = await club()
    await giveTrn(c.company)
    await openNight(c)
    const start = (label: string) =>
      c.owner.call(nightlifeApi.startShisha, {
        body: {
          label,
          flavour: 'Mint',
          seats: 1,
          ageChecked: true,
          deposit: { paymentId: crypto.randomUUID(), amountFils: 10_000, method: 'card' },
        },
      })
    const first = await start('T1')
    const second = await start('T2')
    expect((await c.owner.call(nightlifeApi.shishaBoard)).sessions.map((s) => s.depositFils)).toEqual([
      10_000, 10_000,
    ])
    const end = (who: typeof c.owner, id: string, deposit?: 'return' | 'keep') =>
      who.call(nightlifeApi.endShisha, { params: { id }, body: deposit ? { deposit } : {} })
    await expect(end(c.owner, first.id)).rejects.toMatchObject({ code: 'deposit_decide' })
    const waiter = await t.person(c.company, 'waiter', { branchId: c.company.branchId })
    await expect(end(waiter, first.id, 'return')).rejects.toMatchObject({ status: 403 })
    await end(c.owner, first.id, 'return')
    await end(c.owner, second.id, 'keep')
    await expect(end(c.owner, second.id, 'keep')).rejects.toMatchObject({ code: 'session_over' })
    await t.drainEvents()

    const accounts = await books(c.company, '2027-01-01')
    expect(Object.values(accounts).reduce((sum, fils) => sum + fils, 0)).toBe(0)
    // AED 200 in by card, AED 100 back; the kept AED 100 is a sale with 5% VAT inside, nothing is owed.
    expect(accounts['Card payments on the way to the bank']).toBe(10_000)
    expect(accounts['VAT collected on sales']).toBe(-476)
    expect(Object.entries(accounts).filter(([name]) => /deposit/i.test(name))).toEqual([])
    const { items } = await c.owner.call(taxApi.listInvoices, { query: {} })
    expect(items.map((i) => i.totalFils)).toEqual([10_000])
  })

  it('takes a cash deposit only into an open drawer, and pays it back from it', async () => {
    const c = await club()
    await openNight(c)
    const start = () =>
      c.owner.call(nightlifeApi.startShisha, {
        body: {
          label: 'T3',
          flavour: 'Mint',
          seats: 1,
          ageChecked: true,
          deposit: { paymentId: crypto.randomUUID(), amountFils: 10_000, method: 'cash' },
        },
      })
    await expect(start()).rejects.toMatchObject({ code: 'no_shift' })
    // The refused start left no session holding a seat.
    expect((await c.owner.call(nightlifeApi.shishaBoard)).seatsUsed).toBe(0)
    await c.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 20_000 } })
    const session = await start()
    await c.owner.call(nightlifeApi.endShisha, { params: { id: session.id }, body: { deposit: 'return' } })
    await t.drainEvents()
    const accounts = await books(c.company, '2027-01-01')
    expect(Object.entries(accounts).filter(([name]) => /deposit/i.test(name))).toEqual([])
  })

  it('is never started in Sharjah', async () => {
    const c = await club({ emirate: 'SHJ', alcoholLicensed: false, shishaLicensed: false })
    await expect(
      c.owner.call(nightlifeApi.startShisha, {
        body: { label: 'T1', flavour: 'Mint', seats: 1, ageChecked: true },
      }),
    ).rejects.toMatchObject({ code: 'serve_emirate_ban' })
    expect((await c.owner.call(nightlifeApi.settings)).dry).toBe(true)
  })
})

describe('cloakroom, lost property and bottles', () => {
  it('numbers tickets from one each night and marks an old bottle', async () => {
    const c = await club()
    await openNight(c)
    await setUpNights(c.company, c.menu.items, { bottleDays: 1 })
    const first = await c.owner.call(nightlifeApi.takeCoat, { body: { items: 2 } })
    const second = await c.owner.call(nightlifeApi.takeCoat, { body: { items: 1, wristband: 'W1' } })
    expect([first.number, second.number]).toEqual([1, 2])
    await c.owner.call(nightlifeApi.returnCoat, { params: { id: first.id } })
    await expect(c.owner.call(nightlifeApi.returnCoat, { params: { id: first.id } })).rejects.toMatchObject({
      code: 'already_returned',
    })
    await c.owner.call(nightlifeApi.found, { body: { description: 'Black wallet', place: 'Bar' } })
    const [lost] = await c.owner.call(nightlifeApi.lost)
    await c.owner.call(nightlifeApi.closeLost, {
      params: { id: lost?.id as string },
      body: { state: 'returned', claimedBy: 'Sara' },
    })
    await c.owner.call(nightlifeApi.storeBottle, {
      body: { guestName: 'Khalid', itemName: 'House gin', levelPct: 60 },
    })
    expect(await c.owner.call(nightlifeApi.bottles)).toMatchObject([
      { expired: false, expiresOn: '2027-01-02' },
    ])
    t.clock.set('2027-01-03T08:00:00Z')
    const [bottle] = await c.owner.call(nightlifeApi.bottles)
    expect(bottle).toMatchObject({ expired: true })
    await c.owner.call(nightlifeApi.closeBottle, {
      params: { id: bottle?.id as string },
      body: { state: 'discarded' },
    })
  })
})

describe('the dishes charges are sold as', () => {
  it('make themselves once, work at the door, and stay off guests’ menus', async () => {
    const company = await t.company(CLUB)
    await seedMenu(t, company)
    t.clock.set('2027-01-01T08:00:00Z')
    const waiter = await t.person(company, 'waiter', { branchId: company.branchId })
    // Somebody who only works the door changes nothing by looking.
    expect((await waiter.call(nightlifeApi.settings)).settings.entryItemId).toBeNull()
    const first = (await company.owner.call(nightlifeApi.settings)).settings
    expect(first.entryItemId).not.toBeNull()
    expect(first.shortfallItemId).not.toBeNull()
    const again = (await company.owner.call(nightlifeApi.settings)).settings
    expect(again.entryItemId).toBe(first.entryItemId)

    const on = async (channel: 'counter' | 'table_qr') =>
      (await company.owner.call(catalogApi.sellableMenu, { query: { channel } })).items.map((i) => i.id)
    expect(await on('counter')).toContain(first.entryItemId)
    expect(await on('table_qr')).not.toContain(first.entryItemId)

    const id = await openNight({ company })
    const inside = await admit(company, id, { people: 2, wristband: 'H1' })
    expect(inside.checkId).not.toBeNull()
    expect((await company.owner.call(nightlifeApi.doorBoard)).unpaid).toMatchObject([{ amountFils: 20_000 }])

    // Choosing otherwise is respected.
    await company.owner.call(nightlifeApi.saveSettings, { body: { ...first, entryItemId: null } })
    expect((await company.owner.call(nightlifeApi.settings)).settings.entryItemId).toBeNull()
  })
})

describe('what a night must not lose sight of', () => {
  it('shows covers not paid for people who were let in', async () => {
    const c = await club()
    const id = await openNight(c)
    const first = await admit(c.company, id, { people: 3, wristband: 'U1' })
    const report = () => c.owner.call(nightlifeApi.report, { params: { id } })
    expect(await report()).toMatchObject({ unpaidCoverFils: 30_000, unpaidCoverPeople: 3 })
    const bill = await orderOf(c.company, first.checkId as string)
    await payByCard(c.owner, bill.id, first.checkId as string)
    await t.drainEvents()
    expect(await report()).toMatchObject({ unpaidCoverFils: 0, unpaidCoverPeople: 0 })
  })

  it('ties a VIP deposit to its booking, so the table’s bill offers it first', async () => {
    const c = await club()
    const id = await openNight(c)
    const table = c.tables[0] as string
    await c.owner.call(nightlifeApi.saveTablePrices, {
      params: { id },
      body: { prices: [{ tableId: table, minSpendFils: 100_000, perPerson: false }] },
    })
    const booking = await c.owner.call(nightlifeApi.bookTable, {
      body: { eventId: id, tableId: table, name: 'Khalid', covers: 4 },
    })
    const deposit = { paymentId: crypto.randomUUID(), method: 'card' as const, amountFils: 50_000 }
    await c.owner.call(nightlifeApi.bookingDeposit, { params: { id: booking.id }, body: deposit })
    // A second tap takes nothing more, and a booking holds one deposit.
    await c.owner.call(nightlifeApi.bookingDeposit, { params: { id: booking.id }, body: deposit })
    await expect(
      c.owner.call(nightlifeApi.bookingDeposit, {
        params: { id: booking.id },
        body: { ...deposit, paymentId: crypto.randomUUID() },
      }),
    ).rejects.toMatchObject({ code: 'deposit_already' })
    const row = async () => (await c.owner.call(nightlifeApi.vipBoard, {})).tables[0]?.booking
    expect(await row()).toMatchObject({ depositFils: 50_000, depositLeftFils: 50_000 })

    const { orderId } = await c.owner.call(nightlifeApi.seatBooking, { params: { id: booking.id } })
    await idChecked(c.owner, orderId)
    await c.owner.call(orderingApi.addLines, {
      params: { id: orderId },
      body: { lines: [{ menuItemId: c.menu.items.bottle, qty: 1_000 }], send: true },
    })
    const order = await c.owner.call(orderingApi.order, { params: { id: orderId } })
    const checkId = order.checks[0]?.id as string
    const view = await c.owner.call(paymentsApi.check, { params: { id: checkId } })
    expect(view.deposits).toMatchObject([{ id: deposit.paymentId, matches: true }])
    // What is missing to the minimum is settled before any money goes on the bill.
    await c.owner.call(nightlifeApi.tillShortfall, { params: { id: orderId }, body: { action: 'charge' } })
    await c.owner.call(paymentsApi.pay, {
      params: { id: checkId },
      body: {
        paymentId: crypto.randomUUID(),
        method: 'deposit',
        depositId: deposit.paymentId,
        amountFils: 50_000,
        tipFils: 0,
      },
    })
    expect(await row()).toMatchObject({ depositFils: 50_000, depositLeftFils: 0 })
  })

  it('shows whether a shisha session is on its bill, and says so when it ends unbilled', async () => {
    const c = await club()
    await openNight(c)
    const { orderId } = await c.owner.call(nightlifeApi.openTab, { body: { name: 'Pipe' } })
    await idChecked(c.owner, orderId)
    const start = (label: string, more: Record<string, unknown> = {}) =>
      c.owner.call(nightlifeApi.startShisha, {
        body: { label, flavour: 'Mint', seats: 1, ageChecked: true, ...more },
      })
    const session = async (label: string) =>
      (await c.owner.call(nightlifeApi.shishaBoard)).sessions.find((s) => s.label === label)
    const { id } = await start('S1', { orderId })
    // The second pipe goes out a minute after the first.
    t.clock.set('2027-01-01T18:01:00Z')
    const loose = await start('S2')
    expect(await session('S1')).toMatchObject({ orderId, billing: 'not_billed' })
    expect(await session('S2')).toMatchObject({ orderId: null, billing: 'no_order' })
    await c.owner.call(nightlifeApi.shishaOrder, { params: { id: loose.id }, body: { orderId } })

    await c.owner.call(orderingApi.addLines, {
      params: { id: orderId },
      body: { lines: [{ menuItemId: c.menu.items.shisha, qty: 1_000 }], send: true },
    })
    // One pipe on the bill covers the first session on it, not the second.
    expect(await session('S1')).toMatchObject({ billing: 'billed' })
    expect(await session('S2')).toMatchObject({ billing: 'not_billed' })

    await c.owner.call(nightlifeApi.endShisha, { params: { id }, body: {} })
    await c.owner.call(nightlifeApi.endShisha, { params: { id: loose.id }, body: {} })
    const notices = await t.as(c.company, (ctx) =>
      ctx.tx.selectFrom('platform.notification').select(['kind', 'params']).execute(),
    )
    expect(notices.filter((n) => n.kind === 'nightlife.shisha_unbilled')).toMatchObject([
      { params: { name: 'S2' } },
    ])
  })
})

describe('who may see what', () => {
  it('keeps nights to their company and branch, and reports to those who may', async () => {
    const mine = await club()
    const theirs = await club()
    const id = await openNight(mine)
    await expect(theirs.owner.call(nightlifeApi.event, { params: { id } })).rejects.toMatchObject({
      status: 404,
    })
    expect(await theirs.owner.call(nightlifeApi.events)).toEqual([])
    const waiter = await t.person(mine.company, 'waiter', { branchId: mine.company.branchId })
    await mine.owner.call(nightlifeApi.savePromoter, {
      body: { name: 'Rami', kind: 'promoter', perGuestFils: 2_000, spendBp: 500, active: true },
    })
    // The door needs the names; what people are paid stays with those who plan the night.
    expect(await waiter.call(nightlifeApi.promoters)).toMatchObject([{ perGuestFils: 0, spendBp: 0 }])
    expect(await waiter.call(nightlifeApi.events)).toMatchObject([{ feeFils: 0, promoFils: 0 }])
    await expect(waiter.call(nightlifeApi.report, { params: { id } })).rejects.toMatchObject({ status: 403 })
    await expect(waiter.call(nightlifeApi.createEvent, { body: eventBody() })).rejects.toMatchObject({
      status: 403,
    })
  })
})
