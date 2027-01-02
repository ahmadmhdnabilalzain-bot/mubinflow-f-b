import { complianceApi, floorApi, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { idChecked } from '../../../test/id-checked.ts'
import { seedNightMenu } from '../../../test/night-fixture.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('a licence that covers only part of the venue', () => {
  it('keeps alcohol to the tables of the licensed area, also when a party moves', async () => {
    t.clock.set('2027-01-01T16:00:00Z')
    const company = await t.company({ venueTypes: ['restaurant'], alcoholLicensed: true })
    const owner = company.owner
    const menu = await seedNightMenu(t, company)
    await owner.call(floorApi.quickSetup, {
      body: {
        areas: [
          { name: 'Lounge', count: 1, seats: 4, licensed: true },
          { name: 'Terrace', count: 1, seats: 4 },
        ],
      },
    })
    const plan = await owner.call(floorApi.getPlan)
    const tableIn = (area: string) => plan.tables.find((x) => x.areaName === area)?.id as string
    const order = async (tableId: string) => {
      const { id } = await owner.call(orderingApi.openOrder, {
        body: { channel: 'waiter', tableIds: [tableId], covers: 2 },
      })
      await idChecked(owner, id)
      return id
    }
    const add = (orderId: string, menuItemId: string) =>
      owner.call(orderingApi.addLines, {
        params: { id: orderId },
        body: { lines: [{ menuItemId, qty: 1_000 }], send: true },
      })

    // Until the owner says the licence is limited, every table may be served.
    const outside = await order(tableIn('Terrace'))
    await add(outside, menu.items.bottle)
    await owner.call(orderingApi.cancelLine, {
      params: {
        id: (await owner.call(orderingApi.order, { params: { id: outside } })).lines[0]?.id as string,
      },
      body: { reason: 'Mistake', made: false },
    })

    await owner.call(complianceApi.saveServing, { body: { alcoholLicensedAreasOnly: true } })
    await expect(add(outside, menu.items.bottle)).rejects.toMatchObject({ code: 'serve_outside_area' })
    await add(outside, menu.items.latte)

    // A party with a bottle cannot be moved outside; one without can.
    const inside = await order(tableIn('Lounge'))
    await add(inside, menu.items.bottle)
    await expect(
      owner.call(orderingApi.setTables, {
        params: { id: inside },
        body: { tableIds: [tableIn('Terrace')] },
      }),
    ).rejects.toMatchObject({ code: 'serve_outside_area' })
  })
})
