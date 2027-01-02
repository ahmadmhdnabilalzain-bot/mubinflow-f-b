import { catalogApi, type ItemChanges } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let menuId: string
beforeAll(async () => {
  t = await createTestApp()
  company = await t.company({ alcoholLicensed: true })
  menu = await seedMenu(t, company)
  menuId = (await company.owner.call(catalogApi.listMenus))[0]?.id ?? ''
  // The fixture puts its menu live directly. Publishing it here needs what the law asks for.
  await t.as(company, async (ctx) => {
    await ctx.tx
      .updateTable('catalog.item')
      .set({ nameAr: 'صنف', allergensConfirmed: true, calories: 200 })
      .execute()
    await ctx.tx.updateTable('catalog.section').set({ nameAr: 'قسم' }).execute()
    await ctx.tx.updateTable('catalog.option').set({ nameAr: 'خيار' }).execute()
    await ctx.tx.updateTable('catalog.optionGroup').set({ nameAr: 'مجموعة' }).execute()
  })
})
afterAll(() => t.close())

const priceOf = async (id: string) =>
  (await company.owner.call(catalogApi.getItem, { params: { id } })).priceFils
const edit = (itemIds: string[], changes: ItemChanges, onDate: string | null = null) =>
  company.owner.call(catalogApi.editItems, { body: { itemIds, changes, onDate } })
const changes = () => company.owner.call(catalogApi.menuChanges, { params: { id: menuId } })
const planned = () => company.owner.call(catalogApi.plannedChanges)

describe('publishing and going back', () => {
  it('shows what changed since the menu was published, and puts it back', async () => {
    await company.owner.call(catalogApi.publishMenu, { params: { id: menuId } })
    expect((await changes()).changes).toEqual([])
    const before = await priceOf(menu.items.latte)

    t.clock.advance({ minutes: 1 })
    await edit([menu.items.latte], { priceFils: before + 300 })
    const detail = await company.owner.call(catalogApi.getMenu, { params: { id: menuId } })
    const section = detail.sections[0]?.id ?? ''
    await company.owner.call(catalogApi.removeFromSection, {
      params: { id: section },
      body: { itemId: menu.items.mojito },
    })
    expect((await changes()).changes.map((c) => c.kind).sort()).toEqual(['price', 'removed'])

    t.clock.advance({ minutes: 1 })
    const [version] = await company.owner.call(catalogApi.menuVersions, { params: { id: menuId } })
    await company.owner.call(catalogApi.restoreVersion, {
      params: { id: menuId, versionId: version?.id ?? '' },
    })
    expect((await changes()).changes).toEqual([])
    expect(await priceOf(menu.items.latte)).toBe(before)
    const history = await company.owner.call(catalogApi.priceHistory, {
      query: { itemId: menu.items.latte },
    })
    expect(history.map((h) => h.newFils)).toEqual([before, before + 300])
  })
})

describe('several items at once, now or later', () => {
  it('changes them all now', async () => {
    const ids = [menu.items.latte, menu.items.mojito]
    await edit(ids, { addDiets: ['healthy'], prepArea: 'bar' })
    for (const id of ids) {
      const item = await company.owner.call(catalogApi.getItem, { params: { id } })
      expect([item.diets.includes('healthy'), item.prepArea]).toEqual([true, 'bar'])
    }
  })

  it('waits for the day that was chosen, and makes the change once', async () => {
    t.clock.set('2027-01-10T12:00:00+04:00')
    const before = await priceOf(menu.items.latte)
    await expect(edit([menu.items.latte], { priceFils: 1 }, '2027-01-10')).rejects.toMatchObject({
      code: 'date_passed',
    })
    await edit([menu.items.latte], { priceFils: before + 500 }, '2027-01-12')
    await t.app.worker.runDueSchedules()
    expect(await priceOf(menu.items.latte)).toBe(before)

    t.clock.set('2027-01-12T00:10:00+04:00')
    await t.app.worker.runDueSchedules()
    await t.app.worker.runDueSchedules()
    expect(await priceOf(menu.items.latte)).toBe(before + 500)
    expect((await planned()).map((p) => p.status)).toEqual(['done'])
  })

  it('leaves a cancelled change alone, and reports one that the rules no longer allow', async () => {
    t.clock.set('2027-01-20T12:00:00+04:00')
    const before = await priceOf(menu.items.latte)
    await edit([menu.items.latte], { priceFils: 1 }, '2027-01-21')
    const waiting = (await planned()).find((p) => p.status === 'waiting')
    await company.owner.call(catalogApi.cancelPlanned, { params: { id: waiting?.id ?? '' } })
    await expect(
      company.owner.call(catalogApi.cancelPlanned, { params: { id: waiting?.id ?? '' } }),
    ).rejects.toMatchObject({ code: 'already_done' })

    // A set menu whose only main dish is taken off cannot be filled any more, which a live menu may not have.
    await edit([menu.items.margherita], { status: 'archived' }, '2027-01-22')
    t.clock.set('2027-01-22T08:00:00+04:00')
    await t.app.worker.runDueSchedules()
    expect(await priceOf(menu.items.latte)).toBe(before)
    const row = (await planned()).find((p) => p.onDate === '2027-01-22')
    expect(row).toMatchObject({ status: 'failed', problem: expect.stringMatching(/^publish_/) })
  })
})
