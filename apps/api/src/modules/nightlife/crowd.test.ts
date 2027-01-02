import { floorApi, nightlifeApi, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { idChecked } from '../../../test/id-checked.ts'
import { eventBody, seedNightMenu, setUpNights } from '../../../test/night-fixture.ts'

/** Who is inside against what is allowed, and what the guests a promoter brought really spent. */
let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

async function night(settings: Record<string, unknown> = {}) {
  t.clock.set('2027-01-01T08:00:00Z')
  const company = await t.company({ venueTypes: ['nightclub'], alcoholLicensed: true })
  const menu = await seedNightMenu(t, company)
  await setUpNights(company, menu.items, settings)
  const { owner } = company
  const { id } = await owner.call(nightlifeApi.createEvent, {
    body: eventBody({ capacity: 100, coverFils: 10_000, creditFils: 0 }),
  })
  await owner.call(nightlifeApi.publishEvent, { params: { id } })
  t.clock.set('2027-01-01T18:00:00Z')
  const admit = (people: number, more: Record<string, unknown> = {}) =>
    owner.call(nightlifeApi.admit, {
      params: { id },
      body: { admissionId: crypto.randomUUID(), people, charge: false, ...more },
    })
  const board = () => owner.call(nightlifeApi.doorBoard)
  return { company, menu, owner, id, admit, board }
}

describe('the crowd against the licence', () => {
  it('stops the door at the licensed number and warns before it', async () => {
    const n = await night({ licensedInside: 10 })
    expect(await n.board()).toMatchObject({ allowed: 10 })
    await n.admit(9)
    const warned = await t.as(n.company, (ctx) =>
      ctx.tx
        .selectFrom('platform.notification')
        .select('kind')
        .where('kind', '=', 'nightlife.crowd')
        .execute(),
    )
    expect(warned.length).toBeGreaterThan(0)
    await expect(n.admit(2)).rejects.toMatchObject({ code: 'at_capacity' })
    await n.admit(1)
  })

  it('keeps the night’s own number when no licensed one is set', async () => {
    const n = await night()
    expect(await n.board()).toMatchObject({ allowed: 100, coversOnBills: 0 })
  })

  it('counts the people on open bills beside those the door counted', async () => {
    const n = await night()
    await n.owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Lounge', count: 2, seats: 8 }] } })
    const table = (await n.owner.call(floorApi.listTables))[0]?.id ?? ''
    await n.admit(2)
    await n.owner.call(orderingApi.openOrder, { body: { channel: 'waiter', tableIds: [table], covers: 6 } })
    expect(await n.board()).toMatchObject({ coversOnBills: 6, event: { inside: 2 } })
  })
})

describe('what a promoter really brought', () => {
  it('counts who was listed, who came, and what they spent at the door and the bar', async () => {
    const n = await night()
    const { id: promoterId } = await n.owner.call(nightlifeApi.savePromoter, {
      body: { name: 'Rami', kind: 'promoter', perGuestFils: 1_000, spendBp: 1_000, active: true },
    })
    const entry = await n.owner.call(nightlifeApi.addEntry, {
      params: { id: n.id },
      body: { kind: 'guest', name: 'Dana', plusOnes: 3, promoterId, paysCover: true },
    })
    await n.admit(2, { entryId: entry.id, wristband: 'W1', charge: true })
    const tab = await n.owner.call(nightlifeApi.openTab, { body: { name: 'Dana', wristband: 'W1' } })
    await idChecked(n.owner, tab.orderId)
    await n.owner.call(orderingApi.addLines, {
      params: { id: tab.orderId },
      body: { lines: [{ menuItemId: n.menu.items.mojito, qty: 1_000 }], send: true },
    })
    const [row] = (await n.owner.call(nightlifeApi.report, { params: { id: n.id } })).promoters
    const cover = await n.owner.call(orderingApi.order, { params: { id: tab.orderId } })
    expect(row).toMatchObject({ name: 'Rami', listed: 4, guests: 2 })
    // Their cover charge and their drinks, without VAT.
    expect(row?.spendFils).toBeGreaterThan(cover.totals.netFils)
    expect(row?.commissionFils).toBe(2_000 + Math.round((row?.spendFils ?? 0) * 0.1))
  })
})

describe('a bottle on its way to the table', () => {
  async function sold() {
    const n = await night()
    const bottle = crypto.randomUUID()
    await t.as(n.company, async (ctx) => {
      await ctx.tx
        .insertInto('catalog.item')
        .values({
          id: bottle,
          companyId: ctx.companyId,
          brandId: n.menu.brandId,
          name: 'Gin service',
          nameAr: 'خدمة الجن',
          priceFils: 90_000,
          barcode: '6291000000017',
          allergensConfirmed: true,
          type: 'alcohol',
          prepArea: 'bar',
        })
        .execute()
      await ctx.tx
        .insertInto('catalog.sectionItem')
        .values({
          id: ctx.newId(),
          companyId: ctx.companyId,
          sectionId: n.menu.sectionId,
          itemId: bottle,
          position: 30,
        })
        .execute()
    })
    await setUpNights(n.company, n.menu.items, { packageItemIds: [bottle] })
    const tab = await n.owner.call(nightlifeApi.openTab, { body: { name: 'Booth 3' } })
    await idChecked(n.owner, tab.orderId)
    await n.owner.call(nightlifeApi.sellPackage, {
      params: { id: tab.orderId },
      body: { menuItemId: bottle, choices: [] },
    })
    const runs = () => n.owner.call(nightlifeApi.bottleRuns)
    const report = async () => (await n.owner.call(nightlifeApi.report, { params: { id: n.id } })).bottles
    const [run] = await runs()
    return { ...n, tab, run: run?.id ?? '', runs, report }
  }

  it('is taken by scanning that bottle, then brought to the table, each with a name', async () => {
    const b = await sold()
    expect(await b.runs()).toMatchObject([
      { item: 'Gin service', where: 'Booth 3', state: 'waiting', needsCode: true },
    ])
    const runner = await t.person(b.company, 'waiter', { branchId: b.company.branchId, name: 'Sami' })
    const take = (code?: string) =>
      runner.call(nightlifeApi.takeBottle, { params: { id: b.run }, body: code ? { code } : {} })
    await expect(take()).rejects.toMatchObject({ code: 'scan_needed' })
    await expect(take('1111111111111')).rejects.toMatchObject({ code: 'wrong_bottle' })
    await expect(runner.call(nightlifeApi.deliverBottle, { params: { id: b.run } })).rejects.toMatchObject({
      code: 'not_taken',
    })
    await take('6291000000017')
    expect(await b.runs()).toMatchObject([{ state: 'taken', takenBy: 'Sami' }])
    expect(await b.report()).toMatchObject({
      sold: 1,
      delivered: 0,
      missing: [{ state: 'taken', takenBy: 'Sami' }],
    })
    await runner.call(nightlifeApi.deliverBottle, { params: { id: b.run } })
    expect(await b.runs()).toEqual([])
    expect(await b.report()).toEqual({ sold: 1, delivered: 1, missing: [] })
  })

  it('stays in the night’s figures when it left the bar and was then taken off the bill', async () => {
    const b = await sold()
    await b.owner.call(nightlifeApi.takeBottle, { params: { id: b.run }, body: { code: '6291000000017' } })
    const order = await b.owner.call(orderingApi.order, { params: { id: b.tab.orderId } })
    await b.owner.call(orderingApi.cancelLine, {
      params: { id: order.lines[0]?.id ?? '' },
      body: { reason: 'Changed mind', made: false },
    })
    expect(await b.runs()).toEqual([])
    expect(await b.report()).toMatchObject({ missing: [{ state: 'taken', offBill: true }] })
  })
})
