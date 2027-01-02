import { catalogApi, guestOrderingApi, identityApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { shopVisitor } from '../../../test/guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { translator } from './infrastructure/translator.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  await company.owner.call(guestOrderingApi.saveShop, { body: { enabled: true } })
  await t.drainEvents()
})
afterAll(() => t.close())

const rows = () => company.owner.call(catalogApi.translations, { query: { lang: 'ru' } })
const row = async (id: string) => (await rows()).find((r) => r.id === id)
const guestSees = async () => {
  const guest = await shopVisitor(t, company.branchId)
  return (await guest.call(guestOrderingApi.menu)).translations
}
const save = (id: string, name: string, origin: 'typed' | 'imported' = 'typed') =>
  company.owner.call(catalogApi.saveTranslations, {
    body: { lang: 'ru', origin, rows: [{ kind: 'item', id, name }] },
  })
const approve = (id: string, name: string) =>
  company.owner.call(catalogApi.approveTranslations, {
    body: { lang: 'ru', rows: [{ kind: 'item', id, name }] },
  })

describe('menu translations', () => {
  it('lists every English text a guest meets, with nothing translated yet', async () => {
    const all = await rows()
    expect(new Set(all.map((r) => r.kind))).toEqual(new Set(['item', 'section', 'group', 'option']))
    expect(all.every((r) => r.status === 'missing')).toBe(true)
  })

  it('shows a guest nothing until the owner offers the language and a person approves', async () => {
    const id = menu.items.latte
    await save(id, 'Латте')
    expect(await guestSees()).toBeUndefined()
    await company.owner.call(catalogApi.saveTranslationSettings, { body: { languages: ['ru'] } })
    expect(await guestSees()).toEqual({ ru: {} })
    expect((await approve(id, 'Латте')).approved).toBe(1)
    expect((await guestSees())?.ru?.[id]).toEqual({ name: 'Латте', description: null })
  })

  it('does not approve what the person did not read', async () => {
    const id = menu.items.mojito
    await save(id, 'Мохито')
    expect((await approve(id, 'Что-то другое')).approved).toBe(0)
    expect((await row(id))?.status).toBe('draft')
  })

  it('goes back to English once the English changes', async () => {
    const id = menu.items.latte
    const { id: _, ...item } = await company.owner.call(catalogApi.getItem, { params: { id } })
    await company.owner.call(catalogApi.updateItem, {
      params: { id },
      body: { ...item, name: 'Latte grande' } as never,
    })
    expect((await row(id))?.status).toBe('stale')
    expect((await guestSees())?.ru?.[id]).toBeUndefined()
  })

  it('has a machine draft only what is missing or out of date, and never approves it', async () => {
    const id = menu.items.steak
    await save(id, 'Стейк', 'imported')
    const { drafted } = await company.owner.call(catalogApi.draftTranslations, { body: { lang: 'ru' } })
    expect(drafted).toBeGreaterThan(0)
    expect(await row(id)).toMatchObject({ text: { name: 'Стейк' }, origin: 'imported', status: 'draft' })
    expect(await row(menu.items.latte)).toMatchObject({
      text: { name: '[ru] Latte grande' },
      origin: 'machine',
      status: 'draft',
    })
    expect((await guestSees())?.ru?.[menu.items.latte]).toBeUndefined()
  })

  it('has no stand-in translator on a live system', () => {
    const live = { config: { env: 'production' } } as never
    expect(translator(live)).toBeNull()
  })

  it('is closed to a waiter, and the languages to a manager of one branch among several', async () => {
    const waiter = await t.person(company, 'waiter')
    await expect(waiter.call(catalogApi.translations, { query: { lang: 'ru' } })).rejects.toMatchObject({
      status: 403,
    })
    await company.owner.call(identityApi.createBranch, {
      body: { name: 'Mall', emirate: 'DXB', venueTypes: ['restaurant'] },
    })
    const local = await t.person(company, 'manager', { branchId: company.branchId })
    await expect(
      local.call(catalogApi.approveTranslations, { body: { lang: 'ru', rows: [] } }),
    ).rejects.toMatchObject({ status: 403 })
  })
})
