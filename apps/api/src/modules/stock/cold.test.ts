import { stockApi as api, purchasingApi as buy, complianceApi, type LogInput } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

/** Times are Dubai time, UTC + 4, on Friday 1 January 2027. */
const at = (time: string) => t.clock.set(new Date(`2027-01-01T${time}:00+04:00`).toISOString())

const ingredient = async (c: TestCompany, name: string, storage: 'chilled' | 'frozen' | 'ambient') => {
  const id = newId()
  await c.owner.call(api.saveIngredient, {
    params: { id },
    body: { name, category: 'other', baseUnit: 'g', storage },
  })
  return id
}
const unit = async (c: TestCompany, name: string, kind: 'fridge' | 'freezer') => {
  const id = newId()
  await c.owner.call(complianceApi.saveEquipment, { params: { id }, body: { kind, name } })
  return id
}
const read = async (c: TestCompany, body: LogInput) => {
  const done = await c.owner.call(complianceApi.record, { body })
  await t.drainEvents()
  return done
}
const notices = (c: TestCompany) =>
  t.as(c, (ctx) =>
    ctx.tx
      .selectFrom('platform.notification')
      .select(['kind', 'params'])
      .where('kind', '=', 'stock.cold_risk')
      .execute(),
  )

async function kitchen() {
  at('09:00')
  const c = await t.company()
  await t.drainEvents()
  const chicken = await ingredient(c, 'Chicken', 'chilled')
  const milk = await ingredient(c, 'Milk', 'chilled')
  const peas = await ingredient(c, 'Peas', 'frozen')
  const rice = await ingredient(c, 'Rice', 'ambient')
  const supplier = newId()
  await c.owner.call(buy.saveSupplier, { params: { id: supplier }, body: { name: 'Gulf Foods' } })
  const line = (ingredientId: string, qty: number, netFils: number) => ({
    account: 'stock' as const,
    description: 'goods',
    ingredientId,
    qty,
    netFils,
    vatFils: 0,
  })
  // AED 200 of chicken, 30 of milk, 50 of peas, 40 of rice.
  await c.owner.call(buy.postBill, {
    body: {
      supplierId: supplier,
      number: 'B1',
      date: '2027-01-01',
      receiveNow: true,
      lines: [
        line(chicken, 10_000_000, 20_000),
        line(milk, 5_000_000, 3_000),
        line(peas, 5_000_000, 5_000),
        line(rice, 10_000_000, 4_000),
      ],
    },
  })
  await t.drainEvents()
  return { c, chicken, milk, peas, rice }
}

describe('a fridge that reads too warm', () => {
  it('says what is inside, what it is worth, how long the food holds and what to move first', async () => {
    const { c } = await kitchen()
    const walkIn = await unit(c, 'Walk-in', 'fridge')
    await read(c, { kind: 'fridge', equipmentId: walkIn, tempTenthC: 30 })
    expect((await c.owner.call(api.cold)).units).toEqual([])
    expect(await notices(c)).toEqual([])

    at('11:00')
    await read(c, {
      kind: 'fridge',
      equipmentId: walkIn,
      tempTenthC: 90,
      correctiveAction: 'Closed the door',
    })
    at('11:30')
    await read(c, {
      kind: 'fridge',
      equipmentId: walkIn,
      tempTenthC: 85,
      correctiveAction: 'Called for repair',
    })

    const [warm] = (await c.owner.call(api.cold)).units
    expect(warm).toMatchObject({
      name: 'Walk-in',
      tempTenthC: 85,
      warmSince: '2027-01-01T07:00:00.000Z',
      lastGoodAt: '2027-01-01T05:00:00.000Z',
      // Four hours from the first bad reading.
      throwOutAt: '2027-01-01T11:00:00.000Z',
      valueFils: 23_000,
    })
    // Chilled only: nothing is said about which place the unit is. Dearest first.
    expect(warm?.items.map((i) => [i.name, i.valueFils])).toEqual([
      ['Chicken', 20_000],
      ['Milk', 3_000],
    ])
    expect(warm?.readings.map((r) => [r.tempTenthC, r.ok])).toEqual([
      [30, true],
      [90, false],
      [85, false],
    ])
    // Told once for the warm spell, with the money.
    expect(await notices(c)).toEqual([
      { kind: 'stock.cold_risk', params: { unit: 'Walk-in', amount: '230.00' } },
    ])

    at('12:00')
    await read(c, { kind: 'fridge', equipmentId: walkIn, tempTenthC: 35 })
    expect((await c.owner.call(api.cold)).units).toEqual([])
  })

  it('shows only what is kept in the place the unit is said to be', async () => {
    const { c, milk, rice } = await kitchen()
    const salad = await unit(c, 'Salad fridge', 'fridge')
    const place = newId()
    await c.owner.call(api.savePlace, { params: { id: place }, body: { name: 'Salad fridge' } })
    // Moved there by hand, whatever their usual storage is.
    await t.as(c, async (ctx) => {
      for (const ingredientId of [milk, rice]) {
        await ctx.tx
          .insertInto('stock.movement')
          .values({
            id: ctx.newId(),
            companyId: ctx.companyId,
            branchId: c.branchId,
            placeId: place,
            ingredientId,
            qty: 1_000_000,
            kind: 'count',
            businessDay: '2027-01-01',
            sourceId: ctx.newId(),
            lineKey: 'x',
            at: ctx.now.toISOString(),
          })
          .execute()
      }
    })
    await c.owner.call(api.setUnitPlace, { params: { id: salad }, body: { placeId: place } })
    await read(c, { kind: 'fridge', equipmentId: salad, tempTenthC: 120, correctiveAction: 'Moved food' })
    const report = await c.owner.call(api.cold)
    expect(report.units[0]?.placeId).toBe(place)
    expect(report.units[0]?.items.map((i) => i.name).sort()).toEqual(['Milk', 'Rice'])
    await expect(
      c.owner.call(api.setUnitPlace, { params: { id: salad }, body: { placeId: newId() } }),
    ).rejects.toMatchObject({ status: 404 })
  })

  it('gives a freezer no time, and keeps money from those who may not see costs', async () => {
    const { c } = await kitchen()
    const chest = await unit(c, 'Chest', 'freezer')
    await read(c, { kind: 'freezer', equipmentId: chest, tempTenthC: -90, correctiveAction: 'Reset' })
    const cook = await t.person(c, 'kitchen', { branchId: c.branchId })
    const seen = await cook.call(api.cold)
    expect(seen.units[0]).toMatchObject({ throwOutAt: null, valueFils: null, lastGoodAt: null })
    expect(seen.units[0]?.items).toMatchObject([{ name: 'Peas', valueFils: null }])
    await expect(
      cook.call(api.setUnitPlace, { params: { id: chest }, body: { placeId: null } }),
    ).rejects.toMatchObject({ status: 403 })
  })
})
