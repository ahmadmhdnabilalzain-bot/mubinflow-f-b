import { catalogApi, insightsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'

let t: TestApp
let co: TestCompany
let menu: Awaited<ReturnType<typeof seedMenu>>

const list = () => co.owner.call(insightsApi.neighbourPrices, { query: { branchId: co.branchId } })
const note = (place: string, priceFils: number, seenOn = '2027-01-01', id = newId()) =>
  co.owner.call(insightsApi.noteNeighbourPrice, {
    params: { id },
    body: { branchId: co.branchId, itemId: menu.items.margherita, place, priceFils, seenOn },
  })

beforeAll(async () => {
  t = await createTestApp()
  co = await t.company()
  menu = await seedMenu(t, co)
}, 120_000)
afterAll(() => t.close())

describe('neighbours’ prices', () => {
  it('sets ours beside the middle of the newest price of each place', async () => {
    const ours = (await co.owner.call(catalogApi.sellableMenu, { query: { channel: 'waiter' } })).items.find(
      (i) => i.id === menu.items.margherita,
    )?.priceFils as number
    await note('Pizza Corner', ours - 2_000, '2026-01-01')
    await note('Pizza corner ', ours - 500)
    await note('Napoli', ours + 500)
    await note('Old Oven', ours - 1_000, '2026-05-01')
    const [dish] = await list()
    expect(dish?.places.map((p) => [p.place.trim(), p.priceFils - ours, p.old])).toEqual([
      ['Old Oven', -1_000, true],
      ['Pizza corner', -500, false],
      ['Napoli', 500, false],
    ])
    expect(dish).toMatchObject({
      oursFils: ours,
      middleFils: ours - 500,
      overBp: Math.round((500 * 10_000) / (ours - 500)),
    })
  })

  it('takes a price off, and keeps it from a waiter and from another company', async () => {
    const [dish] = await list()
    const first = dish?.places[0]?.id as string
    const waiter = await t.person(co, 'waiter')
    await expect(
      waiter.call(insightsApi.removeNeighbourPrice, { params: { id: first } }),
    ).rejects.toMatchObject({ code: 'forbidden' })
    const other = await t.company()
    await expect(
      other.owner.call(insightsApi.removeNeighbourPrice, { params: { id: first } }),
    ).rejects.toMatchObject({ code: 'not_found' })
    await co.owner.call(insightsApi.removeNeighbourPrice, { params: { id: first } })
    expect((await list())[0]?.places).toHaveLength(2)
  })
})
