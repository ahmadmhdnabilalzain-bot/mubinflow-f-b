import { catalogApi, devicesApi, identityApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

/** Screens in the venue that show the menu. */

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

async function screen(name: string) {
  const { device, pairingCode } = await company.owner.call(identityApi.createDevice, {
    body: { name, kind: 'menu_board' },
  })
  const { deviceToken } = await t.anonymous().call(identityApi.pairDevice, { body: { code: pairingCode } })
  const client = new Client(t.app, { deviceToken })
  return {
    id: device.id,
    shows: () => client.call(devicesApi.menuBoard),
  }
}

const save = (screens: string[], sectionIds: string[] = [], id = crypto.randomUUID()) =>
  company.owner
    .call(devicesApi.saveMenuBoard, {
      params: { id },
      body: {
        name: 'Counter',
        channel: 'waiter',
        sectionIds,
        orientation: 'landscape',
        language: 'side',
        pageSeconds: 10,
        pictures: false,
        screens,
      },
    })
    .then(() => id)

const items = (view: Awaited<ReturnType<Awaited<ReturnType<typeof screen>>['shows']>>) =>
  view.sections.flatMap((section) => section.items)

describe('a menu board', () => {
  it('shows nothing until the screen is put on a board, then the menu with today’s prices', async () => {
    const left = await screen('Left')
    const right = await screen('Right')
    await expect(left.shows()).resolves.toMatchObject({ board: null, sections: [] })
    await save([left.id, right.id])
    const view = await right.shows()
    expect(view.position).toBe(1)
    expect(view.calories).toBe(false)
    expect(items(view).length).toBeGreaterThan(2)
  })

  it('follows what has run out', async () => {
    const one = await screen('Counter screen')
    await save([one.id])
    await company.owner.call(catalogApi.setAvailability, {
      body: { itemId: menu.items.latte, action: 'sold_out', for: 'today' },
    })
    expect(items(await one.shows()).find((item) => item.id === menu.items.latte)?.soldOut).toBe(true)
  })

  it('moves a screen to the board it is put on last, and loses a disconnected one', async () => {
    const one = await screen('A')
    const first = await save([one.id])
    await save([one.id])
    const { boards } = await company.owner.call(devicesApi.menuBoards)
    expect(boards.find((board) => board.id === first)?.screens).toEqual([])
    await company.owner.call(identityApi.revokeDevice, { params: { id: one.id } })
    const after = await company.owner.call(devicesApi.menuBoards)
    expect(after.boards.flatMap((board) => board.screens)).toEqual([])
    expect(after.screens).toEqual([])
  })

  it('takes only screens paired as menu boards, and none of another company', async () => {
    const { device } = await company.owner.call(identityApi.createDevice, {
      body: { name: 'Till', kind: 'till' },
    })
    await expect(save([device.id])).rejects.toMatchObject({ code: 'not_a_menu_screen' })
    const theirs = await t.company()
    const mine = await save([])
    await expect(
      theirs.owner.call(devicesApi.removeMenuBoard, { params: { id: mine } }),
    ).resolves.toBeTruthy()
    expect((await company.owner.call(devicesApi.menuBoards)).boards.map((b) => b.id)).toContain(mine)
  })
})
