import { guestOrderingApi as api, orderingApi } from '@mubinflow/contracts'
import { guideAmount } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { phoneAt } from '../../../test/guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

/** A guide price in a tourist's own currency. The clock starts on 1 January 2027. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
})
afterAll(() => t.close())

const shown = async () => (await (await phoneAt(t, company, tables.T1 ?? '')).call(api.menu)).guide
const save = async (guidePrices: {
  on: boolean
  source?: string | null
  asOf?: string | null
  rates?: { code: 'EUR' | 'GBP' | 'USD'; rateMicros: number }[]
}) => {
  const { todayCode: _, ...settings } = await company.owner.call(api.getSettings)
  await company.owner.call(api.saveSettings, {
    body: { ...settings, guidePrices: { source: null, asOf: null, rates: [], ...guidePrices } },
  })
}

describe('prices in a tourist’s currency', () => {
  it('are not shown unless the venue switches them on', async () => {
    expect(await shown()).toBeUndefined()
  })

  it('come with their source and date: dollars from the peg, others as the owner typed them', async () => {
    await save({
      on: true,
      source: 'Central Bank',
      asOf: '2026-12-30',
      rates: [{ code: 'EUR', rateMicros: 4_000_000 }],
    })
    const guide = await shown()
    expect(guide).toEqual([
      {
        code: 'USD',
        rateMicros: 3_672_500,
        source: expect.stringContaining('peg'),
        asOf: '1997-11-01',
      },
      { code: 'EUR', rateMicros: 4_000_000, source: 'Central Bank', asOf: '2026-12-30' },
    ])
    expect(guideAmount(4_500, 4_000_000)).toBeCloseTo(11.25)
  })

  it('drop a typed rate that has grown old, and one with no source or date', async () => {
    await save({
      on: true,
      source: 'Central Bank',
      asOf: '2026-11-01',
      rates: [{ code: 'EUR', rateMicros: 4_000_000 }],
    })
    expect((await shown())?.map((r) => r.code)).toEqual(['USD'])
    await save({ on: true, rates: [{ code: 'GBP', rateMicros: 4_600_000 }] })
    expect((await shown())?.map((r) => r.code)).toEqual(['USD'])
  })

  it('never change what is charged', async () => {
    const guest = await phoneAt(t, company, tables.T2 ?? '')
    await guest.call(api.send, { body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }] } })
    const { orders } = await company.owner.call(orderingApi.board)
    expect(orders[0]?.totalFils).toBe(2_000)
  })
})
