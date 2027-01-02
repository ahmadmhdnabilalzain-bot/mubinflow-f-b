import { purchasingApi, stockApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

let company: TestCompany
let supplier: string
let main: string
let cold: string
let bacon: string
let flour: string
let gin: string

const ingredient = async (name: string, more: object = {}) => {
  const id = crypto.randomUUID()
  await company.owner.call(stockApi.saveIngredient, {
    params: { id },
    body: { name, category: 'other', baseUnit: 'g', ...more } as never,
  })
  return id
}
const store = (id: string, name: string, keeps?: 'any' | 'pork' | 'alcohol') =>
  company.owner.call(stockApi.savePlace, { params: { id }, body: { name, ...(keeps ? { keeps } : {}) } })
const level = (id: string, placeId: string) =>
  company.owner.call(stockApi.saveLevel, { params: { id }, body: { reorderQty: null, placeId } })
const deliver = (ingredientId: string) =>
  company.owner.call(purchasingApi.receive, {
    body: {
      supplierId: supplier,
      lines: [{ ingredientId, packName: 'Box', packQty: 1_000_000, priceFils: 1_000, packs: 1_000 }],
    },
  })
const where = async (id: string) =>
  (await company.owner.call(stockApi.detail, { params: { id } })).places.filter((p) => p.qty !== 0)

beforeEach(async () => {
  company = await t.company()
  supplier = crypto.randomUUID()
  await company.owner.call(purchasingApi.saveSupplier, {
    params: { id: supplier },
    body: { name: 'Foods' },
  })
  main = (await company.owner.call(stockApi.places))[0]?.id as string
  cold = crypto.randomUUID()
  bacon = await ingredient('Bacon', { containsPork: true })
  flour = await ingredient('Flour')
  gin = await ingredient('Gin', { category: 'alcohol' })
})

describe('pork and alcohol kept apart', () => {
  it('takes no pork until there is a store room for it, then puts it there by itself', async () => {
    await expect(deliver(bacon)).rejects.toMatchObject({ code: 'pork_needs_store' })
    await store(cold, 'Pork store', 'pork')
    await deliver(bacon)
    await deliver(flour)
    await t.drainEvents()
    expect(await where(bacon)).toMatchObject([{ placeId: cold }])
    expect(await where(flour)).toMatchObject([{ placeId: main }])
  })

  it('refuses the wrong room when somebody chooses it, for pork and for other food', async () => {
    await store(cold, 'Pork store', 'pork')
    await expect(level(bacon, main)).rejects.toMatchObject({ code: 'pork_apart' })
    await expect(level(flour, cold)).rejects.toMatchObject({ code: 'pork_apart' })
    await deliver(bacon)
    await t.drainEvents()
    await expect(
      company.owner.call(stockApi.movePlace, {
        body: { ingredientId: bacon, fromPlaceId: cold, toPlaceId: main, qty: 100 },
      }),
    ).rejects.toMatchObject({ code: 'pork_apart' })
  })

  it('does not let a room be marked while it holds what may not be there', async () => {
    await deliver(flour)
    await t.drainEvents()
    await expect(store(main, 'Store room', 'pork')).rejects.toMatchObject({ code: 'room_holds_other' })
    // Renaming it leaves what it is for as it was.
    await store(cold, 'Pork store', 'pork')
    await store(cold, 'Cold pork store')
    expect((await company.owner.call(stockApi.places)).find((p) => p.id === cold)?.keeps).toBe('pork')
  })

  it('keeps alcohol in its own room once one is marked for it', async () => {
    await store(cold, 'Liquor store', 'alcohol')
    await expect(level(gin, main)).rejects.toMatchObject({ code: 'alcohol_apart' })
    await expect(level(flour, cold)).rejects.toMatchObject({ code: 'alcohol_apart' })
    await deliver(gin)
    await t.drainEvents()
    expect(await where(gin)).toMatchObject([{ placeId: cold }])
  })
})
