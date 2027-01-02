import { catalogApi, type OrderLineRequest, orderingApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

/** Options inside options, and "on the side" (7.1.3). */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>
const ids = {
  extras: newId(),
  salad: newId(),
  fries: newId(),
  dressing: newId(),
  ranch: newId(),
  nut: newId(),
}

const option = (id: string, name: string, more: Record<string, unknown> = {}) => ({
  id,
  name,
  nameAr: null,
  priceFils: 0,
  isDefault: false,
  maxQty: 1,
  addsAllergens: [],
  removesAllergens: [],
  removesTag: null,
  calories: null,
  ...more,
})

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
  const owner = company.owner
  const dressing = newId()
  // The dressing is asked only of whoever takes the salad.
  await owner.call(catalogApi.saveGroup, {
    params: { id: dressing },
    body: {
      kind: 'choice',
      name: 'Dressing',
      nameAr: null,
      min: 1,
      max: 1,
      options: [
        option(ids.ranch, 'Ranch', { priceFils: 200 }),
        option(ids.nut, 'Walnut', { addsAllergens: ['tree_nuts'] }),
      ],
    },
  })
  await owner.call(catalogApi.saveGroup, {
    params: { id: ids.extras },
    body: {
      kind: 'choice',
      name: 'Side',
      nameAr: null,
      min: 1,
      max: 1,
      options: [
        option(ids.salad, 'Salad', { followGroupId: dressing }),
        option(ids.fries, 'Fries', { isDefault: true }),
      ],
    },
  })
  await t.as(company, (ctx) =>
    ctx.tx
      .insertInto('catalog.itemOptionGroup')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        itemId: menu.items.latte,
        groupId: ids.extras,
        position: 5,
      })
      .execute(),
  )
})
afterAll(() => t.close())

const line = (options: { optionId: string; onSide?: boolean }[]): OrderLineRequest => ({
  menuItemId: menu.items.latte,
  qty: 1_000,
  options,
})
const order = async () => company.owner.call(orderingApi.openOrder, { body: { channel: 'takeaway' } })
const add = (orderId: string, lines: OrderLineRequest[]) =>
  company.owner.call(orderingApi.addLines, { params: { id: orderId }, body: { lines, send: true } })

describe('options inside options', () => {
  it('asks the inner question only of the option that has it, and charges it', async () => {
    const { id } = await order()
    await expect(add(id, [line([{ optionId: ids.salad }])])).rejects.toMatchObject({
      code: 'too_few_options',
    })
    await expect(add(id, [line([{ optionId: ids.fries }, { optionId: ids.ranch }])])).rejects.toMatchObject({
      code: 'option_unknown',
    })
    const view = await add(id, [line([{ optionId: ids.salad }, { optionId: ids.ranch }])])
    expect(view.lines[0]?.options.map((o) => o.name)).toEqual(['Full fat', 'Salad', 'Ranch'])
    expect(view.lines[0]?.grossFils).toBe(2_200)
    // With fries nothing more is asked.
    await add(id, [line([])])
  })

  it('stops an allergen that only the inner choice brings', async () => {
    const order = await company.owner.call(orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables.T1] },
    })
    await company.owner.call(orderingApi.updateOrder, {
      params: { id: order.id },
      body: { allergies: ['tree_nuts'] },
    })
    await expect(
      add(order.id, [line([{ optionId: ids.salad }, { optionId: ids.nut }])]),
    ).rejects.toMatchObject({ code: 'allergy' })
  })

  it('goes only one level deep', async () => {
    const third = newId()
    await expect(
      company.owner.call(catalogApi.saveGroup, {
        params: { id: third },
        body: {
          kind: 'choice',
          name: 'Third',
          nameAr: null,
          min: 0,
          max: 1,
          options: [option(newId(), 'Deeper', { followGroupId: ids.extras })],
        },
      }),
    ).rejects.toMatchObject({ code: 'nested_too_deep' })
  })
})

describe('on the side', () => {
  it('is said on the order, the kitchen ticket and a repeated round', async () => {
    const { id } = await order()
    const view = await add(id, [line([{ optionId: ids.salad }, { optionId: ids.ranch, onSide: true }])])
    expect(view.lines[0]?.options.find((o) => o.name === 'Ranch')?.onSide).toBe(true)
    const board = await company.owner.call(orderingApi.kitchen, { query: {} })
    const ticket = board.tickets.find((k) => k.orderId === id)
    expect(ticket?.lines[0]?.options.find((o) => o.name === 'Ranch')?.onSide).toBe(true)
    const again = await company.owner.call(orderingApi.repeatRound, { params: { id }, body: {} })
    expect(again.lines.at(-1)?.options.find((o) => o.name === 'Ranch')?.onSide).toBe(true)
  })
})

describe('the menu around it', () => {
  it('can mark an inner option as run out, and keeps the inner group while it is asked', async () => {
    const board = await company.owner.call(catalogApi.availability, {})
    expect(board.options.map((o) => o.name)).toContain('Walnut')
    const groups = await company.owner.call(catalogApi.listGroups, {})
    const dressing = groups.find((g) => g.name === 'Dressing')
    await expect(
      company.owner.call(catalogApi.archiveGroup, { params: { id: dressing?.id ?? '' } }),
    ).rejects.toMatchObject({ code: 'group_in_use' })
  })
})
