import {
  catalogApi,
  complianceApi,
  guestOrderingApi,
  nightlifeApi,
  orderingApi,
  peopleApi,
  type StaffInput,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { displayFrom, MUSIC_FEE, requirement } from '@mubinflow/uae-rules'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from './floor-fixture.ts'
import { phoneAt } from './guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { idChecked } from './id-checked.ts'
import { seedMenu } from './menu-fixture.ts'
import { eventBody, givePermits, seedNightMenu, setUpNights } from './night-fixture.ts'

/** Hours, places and people under the alcohol, shisha and Ramadan rules. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

/** 2027-01-01 is a Friday. */
const at = (day: string, time: string) => t.clock.set(`${day}T${time}:00+04:00`)

async function licensed(branch: Record<string, unknown> = {}) {
  at('2027-01-01', '12:00')
  return t.company({ alcoholLicensed: true, ...branch })
}

const serving = (c: TestCompany) => c.owner.call(complianceApi.serving)
const saveServing = (c: TestCompany, body: Record<string, unknown>) =>
  c.owner.call(complianceApi.saveServing, { body })

describe('alcohol hours', () => {
  it('can differ by weekday, and be extended for one date', async () => {
    const c = await licensed()
    await saveServing(c, {
      alcoholFrom: '12:00',
      alcoholTo: '23:00',
      alcoholWeek: [{ day: 5, from: '16:00', to: '23:00' }],
      alcoholExtensions: [{ date: '2027-01-02', until: '23:45' }],
    })
    const allowed = async () => (await serving(c)).alcohol.allowed
    at('2027-01-01', '13:00')
    expect(await allowed()).toBe(false)
    at('2027-01-01', '17:00')
    expect(await allowed()).toBe(true)
    at('2027-01-01', '23:30')
    expect(await allowed()).toBe(false)
    at('2027-01-02', '13:00')
    expect(await allowed()).toBe(true)
    at('2027-01-02', '23:30')
    expect(await allowed()).toBe(true)
  })

  it('in Abu Dhabi are only while food is served', async () => {
    const c = await licensed({ emirate: 'AUH' })
    await saveServing(c, { foodFrom: '12:00', foodTo: '22:00' })
    at('2027-01-01', '13:00')
    expect((await serving(c)).alcohol.allowed).toBe(true)
    at('2027-01-01', '22:30')
    expect((await serving(c)).alcohol).toMatchObject({ allowed: false, reason: 'no_food' })
  })
})

describe('free drinks in Abu Dhabi', () => {
  it('are not given away by a manager either', async () => {
    for (const emirate of ['AUH', 'DXB'] as const) {
      const c = await licensed({ emirate, venueTypes: ['nightclub'] })
      const menu = await seedNightMenu(t, c)
      await setUpNights(c, menu.items)
      const order = await c.owner.call(orderingApi.openOrder, { body: { channel: 'counter' } })
      await idChecked(c.owner, order.id)
      await c.owner.call(orderingApi.addLines, {
        params: { id: order.id },
        body: { lines: [{ menuItemId: menu.items.mojito as string, qty: 1000 }], send: true },
      })
      const line = (await c.owner.call(orderingApi.order, { params: { id: order.id } })).lines[0]
      const comp = () =>
        c.owner.call(nightlifeApi.giveComp, {
          body: { orderId: order.id, lineId: line?.id as string, note: 'Birthday' },
        })
      if (emirate === 'AUH') await expect(comp()).rejects.toMatchObject({ code: 'alcohol_offer' })
      else await comp()
    }
  })
})

describe('a guest ordering by table code', () => {
  it('sees drink only once the owner lets guests order it, and never an offer by name', async () => {
    const c = await licensed()
    const menu = await seedMenu(t, c)
    const tables = await seedTables(t, c)
    const mojito = menu.items.mojito as string
    await c.owner.call(catalogApi.savePromotion, {
      params: { id: newId() },
      body: {
        name: 'Mojito Madness',
        nameAr: null,
        kind: 'buy_get',
        buyItemIds: [mojito],
        buyQty: 1,
        getItemIds: [mojito],
        getQty: 1,
        percentOff: 5000,
        amountOff: null,
        code: null,
        maxPerOrder: null,
        maxPerDay: null,
        maxTotal: null,
        stackable: false,
        priority: 0,
        branchIds: null,
        channels: [],
        schedule: null,
      },
    })
    const seen = async () => {
      const guest = await phoneAt(t, c, tables.T1 as string)
      return guest.call(guestOrderingApi.menu, { query: {} })
    }
    expect((await seen()).items.some((i) => i.id === mojito)).toBe(false)
    await saveServing(c, { alcoholSelfOrder: 'allow' })
    const shown = await seen()
    expect(shown.items.some((i) => i.id === mojito)).toBe(true)
    expect(JSON.stringify(shown)).not.toContain('Mojito Madness')
  })
})

describe('trained staff in Abu Dhabi', () => {
  it('are asked for on the rota of those who serve drink', async () => {
    const c = await licensed({ emirate: 'AUH' })
    const id = newId()
    await c.owner.call(peopleApi.saveStaff, {
      params: { id },
      body: {
        name: 'Amal',
        job: 'bartender',
        homeBranchId: c.branchId,
        branchIds: [c.branchId],
        startDate: '2026-01-01',
        birthDate: '1995-05-05',
      } as StaffInput,
    })
    await c.owner.call(peopleApi.saveShift, {
      params: { id: newId() },
      body: { day: '2027-01-02', job: 'bartender', staffId: id, from: '18:00', to: '23:00', breakMinutes: 0 },
    })
    const codes = async () =>
      (await c.owner.call(peopleApi.rotaWeek, { query: { week: '2027-01-02' } })).warnings.map((w) => w.code)
    expect(await codes()).toContain('alcohol_training')
    await c.owner.call(peopleApi.recordTraining, {
      body: { course: 'alcohol_service', completedOn: '2026-12-01', expiresOn: '2029-12-01', staffIds: [id] },
    })
    expect(await codes()).not.toContain('alcohol_training')
  })
})

describe('shisha zones', () => {
  it('each keep to the seats of their permit', async () => {
    at('2027-01-01', '20:00')
    const c = await t.company({ venueTypes: ['shisha'], shishaLicensed: true })
    const menu = await seedNightMenu(t, c)
    await setUpNights(c, menu.items, {
      shishaSeats: 10,
      shishaZones: [
        { name: 'Terrace', seats: 3 },
        { name: 'Hall', seats: 7 },
      ],
    })
    const start = (seats: number, zone?: string) =>
      c.owner.call(nightlifeApi.startShisha, {
        body: { label: 'T1', flavour: 'Mint', seats, ageChecked: true, zone },
      })
    await expect(start(1)).rejects.toMatchObject({ code: 'zone_needed' })
    await start(3, 'Terrace')
    await expect(start(1, 'Terrace')).rejects.toMatchObject({ code: 'no_seats_in_zone' })
    await start(4, 'Hall')
    const board = await c.owner.call(nightlifeApi.shishaBoard)
    expect(board.zones).toEqual([
      { name: 'Terrace', seats: 3, used: 3 },
      { name: 'Hall', seats: 7, used: 4 },
    ])
  })
})

describe('Ramadan', () => {
  it('closes a Dubai nightclub only when the venue says the circular does', async () => {
    at('2027-02-10', '12:00')
    const c = await t.company({ venueTypes: ['nightclub'] })
    const menu = await seedNightMenu(t, c)
    await setUpNights(c, menu.items)
    await givePermits(c, '2028-01-01')
    const ramadan = { from: '2027-02-08', to: '2027-03-09' }
    await saveServing(c, { ramadan })
    const plan = async () =>
      (await c.owner.call(nightlifeApi.createEvent, { body: eventBody({ date: '2027-02-10' }) })).id
    const publish = (id: string) => c.owner.call(nightlifeApi.publishEvent, { params: { id } })
    const open = await plan()
    await publish(open)
    await saveServing(c, { ramadan: { ...ramadan, nightclubsClosed: true } })
    await expect(publish(await plan())).rejects.toMatchObject({ code: 'permit_missing' })
    at('2027-02-10', '22:00')
    await expect(
      c.owner.call(nightlifeApi.admit, { params: { id: open }, body: { admissionId: newId(), people: 1 } }),
    ).rejects.toMatchObject({ code: 'ramadan_closed' })
  })

  it('in Sharjah gives the time food may be displayed, and asks for that permit', async () => {
    at('2027-02-10', '12:00')
    const c = await t.company({ emirate: 'SHJ' })
    await saveServing(c, { ramadan: { from: '2027-02-08', to: '2027-03-09', iftarAt: '18:15' } })
    expect(await serving(c)).toMatchObject({ displayFrom: '15:15', displayCaseCm: 100 })
    expect(displayFrom('02:00')).toBe('23:00')
    await c.owner.call(complianceApi.saveAnswers, { body: { answers: { ramadan_display: true } } })
    expect((await c.owner.call(complianceApi.overview)).items.map((i) => i.ruleKey)).toContain(
      'ramadan_display_shj',
    )
  })
})

describe('the music licence', () => {
  it('shows the reported fee by seats, with the cap for a DJ', async () => {
    const c = await licensed()
    const item = (await c.owner.call(complianceApi.overview)).items.find((i) => i.ruleKey === 'music_licence')
    const { musicFee } = await c.owner.call(complianceApi.item, { params: { id: item?.id ?? '' } })
    expect(musicFee).toEqual({ bySeats: MUSIC_FEE.bySeats, djCapFils: 800_000 })
    expect(musicFee?.bySeats.map((x) => [x.upTo, x.fils])).toEqual([
      [50, 150_000],
      [100, 270_000],
      [200, 480_000],
    ])
  })
})

describe('Abu Dhabi tourism licence', () => {
  it('is on the list of a venue with alcohol', () => {
    expect(requirement('dct_tourism_licence')?.applies.anyOf).toContain('alcohol')
  })

  it('is listed for one that never said it holds it', async () => {
    const c = await licensed({ emirate: 'AUH' })
    const keys = (await c.owner.call(complianceApi.overview)).items.map((i) => i.ruleKey)
    expect(keys).toContain('dct_tourism_licence')
    const dry = await t.company({ emirate: 'AUH' })
    await t.drainEvents()
    expect((await dry.owner.call(complianceApi.overview)).items.map((i) => i.ruleKey)).not.toContain(
      'dct_tourism_licence',
    )
  })
})
