import { catalogApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { applyDueChanges } from './application/items-edit.ts'

// What an owner reads afterwards: every price a guest could have paid, who set it, from what to what, and where.

let t: TestApp
let company: TestCompany
let menu: SeededMenu

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())
beforeEach(async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  company = await t.company()
  menu = await seedMenu(t, company)
})

const latte = () => menu.items.latte
const usual = async () =>
  (await company.owner.call(catalogApi.getItem, { params: { id: latte() } })).priceFils
const history = () => company.owner.call(catalogApi.priceHistory, { query: {} })
const onTill = async () =>
  (await company.owner.call(catalogApi.sellableMenu, { query: { channel: 'counter' } })).items.find(
    (i) => i.id === latte(),
  )?.priceFils
const rule = (over: Record<string, unknown> = {}) => ({
  name: 'JBR latte',
  itemIds: [latte()],
  sectionIds: [],
  itemTypes: [],
  branchIds: [company.branchId],
  channels: [],
  schedule: null,
  kind: 'fixed' as const,
  value: 4_000,
  priority: 0,
  ...over,
})
const save = (id: string, body = rule()) => {
  t.clock.advance({ minutes: 1 })
  return company.owner.call(catalogApi.savePriceRule, { params: { id }, body })
}
const happyHour = () =>
  rule({
    name: 'Happy hour',
    branchIds: null,
    kind: 'percent_off',
    value: 5_000,
    priority: 10,
    schedule: { days: [], from: '17:00', to: '19:00' },
  })

describe('a planned price change', () => {
  const plan = (requestId: string, fils = 3_000) =>
    company.owner.call(catalogApi.editItems, {
      body: {
        requestId,
        itemIds: [latte()],
        changes: { prices: { [latte()]: fils } },
        onDate: '2027-01-08',
      },
    })
  const waiting = async () =>
    (await company.owner.call(catalogApi.plannedChanges)).filter((p) => p.status === 'waiting')

  it('is made once, however often it is sent after a lost answer', async () => {
    const requestId = newId()
    const first = await plan(requestId)
    expect(await plan(requestId)).toEqual(first)
    expect(await waiting()).toHaveLength(1)
    // Cancelled, then asked for again: it is a new one.
    await company.owner.call(catalogApi.cancelPlanned, { params: { id: (await waiting())[0]?.id ?? '' } })
    await plan(requestId)
    expect(await waiting()).toHaveLength(1)
  })

  it('holds one price for a dish and a day: a second one replaces it, and says which', async () => {
    const first = await plan(newId(), 600)
    expect(first.replaced).toEqual([])
    const plannedAt = t.clock.now().toISOString()
    t.clock.advance({ minutes: 3 })
    const second = await plan(newId(), 650)
    expect(second.replaced).toEqual([
      { itemName: 'Latte', itemNameAr: expect.anything(), priceFils: 600, byName: 'Owner', plannedAt },
    ])
    expect((await waiting()).map((p) => p.changes.prices?.[latte()])).toEqual([650])
    // Another day has its own.
    const other = await company.owner.call(catalogApi.editItems, {
      body: { itemIds: [latte()], changes: { priceFils: 700 }, onDate: '2027-01-09', atTime: '18:00' },
    })
    expect(other.replaced).toEqual([])
    expect(await waiting()).toHaveLength(2)
    t.clock.set('2027-01-08T08:00:00Z')
    await t.as(company, applyDueChanges)
    expect(await usual()).toBe(650)
  })

  it('takes only the replaced price out of a change that does more, and also when two are sent at once', async () => {
    const pizza = menu.items.margherita
    await company.owner.call(catalogApi.editItems, {
      body: {
        itemIds: [latte(), pizza],
        changes: { priceFils: 900, addDiets: ['vegetarian'] },
        onDate: '2027-01-08',
      },
    })
    await Promise.all([plan(newId(), 600), plan(newId(), 650)])
    const left = await waiting()
    const priced = left.filter((p) => p.changes.prices?.[latte()] !== undefined || p.changes.priceFils)
    expect(priced).toHaveLength(1)
    const both = left.find((p) => p.items.length === 2)
    expect(both?.changes).toEqual({ prices: { [pizza]: 900 }, addDiets: ['vegetarian'] })
  })

  it('is recorded as by the person who planned it, not by the system that applied it', async () => {
    await plan(newId())
    t.clock.set('2027-01-08T08:00:00Z')
    await t.as(company, applyDueChanges)
    expect(await usual()).toBe(3_000)
    const [row] = await history()
    expect(row).toMatchObject({ newFils: 3_000, byName: 'Owner', source: 'planned' })
    expect(row?.at.slice(0, 10)).toBe('2027-01-08')
  })
})

describe('price history', () => {
  it('shows a branch price, who set it, from what to what, and where', async () => {
    const id = newId()
    const before = await usual()
    await save(id)
    await save(id, rule({ value: 2_500 }))
    // Saved again with nothing changed: nothing to tell.
    await save(id, rule({ value: 2_500 }))
    t.clock.advance({ minutes: 1 })
    await company.owner.call(catalogApi.archivePriceRule, { params: { id } })
    expect((await history()).map((r) => [r.oldFils, r.newFils, r.source, r.byName])).toEqual([
      [2_500, before, 'offer', 'Owner'],
      [4_000, 2_500, 'offer', 'Owner'],
      [before, 4_000, 'offer', 'Owner'],
    ])
    expect((await history())[0]?.where).toMatchObject({
      offer: 'JBR latte',
      branchId: company.branchId,
      channels: [],
      timed: false,
    })
  })

  it('shows a happy hour and a channel price, from the price in the branch', async () => {
    await save(newId())
    await save(newId(), happyHour())
    const [row] = await history()
    expect(row).toMatchObject({
      itemId: latte(),
      where: { offer: 'Happy hour', timed: true, branchId: null },
    })
    const usualFils = await usual()
    expect([row?.oldFils, row?.newFils]).toEqual([usualFils, usualFils / 2])
    await save(newId(), rule({ name: 'Delivery', branchIds: null, channels: ['aggregator'], value: 5_500 }))
    expect((await history())[0]).toMatchObject({
      newFils: 5_500,
      where: { offer: 'Delivery', channels: ['aggregator'] },
    })
  })

  it('shows a changed surcharge of a set menu', async () => {
    const set = await company.owner.call(catalogApi.getItem, { params: { id: menu.items.lunch } })
    const [step, ...rest] = set.comboSteps
    const [choice, ...others] = step?.choices ?? []
    if (!step || !choice) throw new Error('the set has no choice')
    await company.owner.call(catalogApi.updateItem, {
      params: { id: set.id },
      body: {
        ...set,
        comboSteps: [
          { ...step, choices: [{ ...choice, surchargeFils: choice.surchargeFils + 1_000 }, ...others] },
          ...rest,
        ],
      },
    })
    const [row] = await history()
    expect(row).toMatchObject({
      itemId: set.id,
      oldFils: choice.surchargeFils,
      newFils: choice.surchargeFils + 1_000,
      byName: 'Owner',
      where: { surcharge: true },
    })
    expect(row?.optionName).toBeTruthy()
  })
})

describe('a branch’s own price', () => {
  const free = (priceBandBp: number) => {
    t.clock.advance({ minutes: 1 })
    return company.owner.call(catalogApi.saveBranchFreedom, {
      body: { branchId: company.branchId, priceBandBp, mayHide: false },
    })
  }
  const ask = (priceFils: number | null) => {
    t.clock.advance({ minutes: 1 })
    return company.owner.call(catalogApi.saveBranchItem, {
      params: { id: latte() },
      body: { priceFils, hidden: false },
      branchId: company.branchId,
    })
  }

  it('is in the history, also when head office takes the freedom back, and a happy hour counts from it', async () => {
    const usualFils = await usual()
    const own = usualFils + usualFils / 2
    await free(5_000)
    await ask(own)
    await save(newId(), happyHour())
    t.clock.set('2027-01-01T18:00:00+04:00')
    expect(await onTill()).toBe(own / 2)
    const rows = await history()
    const told = rows.map((r) => [r.where?.branchId ?? null, r.oldFils, r.newFils, r.source])
    expect(told.slice(0, 2)).toEqual(
      expect.arrayContaining([
        [null, usualFils, usualFils / 2, 'offer'],
        [company.branchId, own, own / 2, 'offer'],
      ]),
    )
    expect(told[2]).toEqual([company.branchId, usualFils, own, 'edit'])
    await free(0)
    expect((await history())[0]).toMatchObject({
      oldFils: own,
      newFils: usualFils,
      byName: 'Owner',
      where: { branchId: company.branchId },
    })
  })
})

describe('a happy hour percentage', () => {
  it('is taken off the price the guest would otherwise pay in that branch', async () => {
    await save(newId())
    await save(newId(), happyHour())
    expect(await onTill()).toBe(4_000)
    t.clock.set('2027-01-01T18:00:00+04:00')
    expect(await onTill()).toBe(2_000)
  })
})
