import { stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { saveFile } from '../../platform/files.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let cook: Client
const beans = newId()

const recipe = (qty: number) => ({
  outputQty: 1_000,
  method: 'Grind\nPull the shot',
  lines: [{ ingredientId: beans, qty }],
})
const save = (qty: number) =>
  company.owner.call(stockApi.saveRecipe, {
    params: { kind: 'item', id: menu.items.latte },
    body: recipe(qty),
  })
const page = (who: Client = cook) => who.call(stockApi.recipeBookPage, { params: { id: menu.items.latte } })
const approve = (approved: boolean, who: Client = company.owner) =>
  who.call(stockApi.approveRecipe, { params: { id: menu.items.latte }, body: { approved } })

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  cook = await t.person(company, 'kitchen', { name: 'Chef' })
  await company.owner.call(stockApi.saveIngredient, {
    params: { id: beans },
    body: { name: 'Coffee beans', baseUnit: 'g', category: 'dry' },
  })
  await save(18_000)
})
afterAll(() => t.close())

describe('the recipe book', () => {
  it('lets a cook read amounts and steps and shows no cost', async () => {
    expect((await cook.call(stockApi.recipeBook)).map((e) => e.name)).toEqual(['Latte'])
    const read = await page()
    expect(read.ingredients).toEqual([{ name: 'Coffee beans', nameAr: null, qty: 18_000, unit: 'g' }])
    expect(read.steps).toEqual(['Grind', 'Pull the shot'])
    expect(JSON.stringify(read)).not.toMatch(/cost|fils/i)
    const waiter = await t.person(company, 'waiter')
    await expect(page(waiter)).rejects.toMatchObject({ status: 403 })
  })

  it('locks an approved recipe until somebody who may unlocks it', async () => {
    await expect(approve(true, cook)).rejects.toMatchObject({ status: 403 })
    expect((await approve(true)).approvedBy).toBeTruthy()
    await expect(save(20_000)).rejects.toMatchObject({ code: 'recipe_locked' })
    await approve(false)
    await expect(save(20_000)).resolves.toBeTruthy()
    expect((await page()).ingredients[0]?.qty).toBe(20_000)
  })

  it('keeps photos private to those who read the book, and locks them too', async () => {
    const png = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#a33' } })
      .png()
      .toBuffer()
    const { id: fileId } = await t.as(company, (ctx) =>
      saveFile(ctx, { data: png, mime: 'image/png', origin: 'own_photo', isPublic: false }),
    )
    const added = await company.owner.call(stockApi.addRecipePhoto, {
      params: { id: menu.items.latte },
      body: { fileId },
    })
    expect(added.photos).toHaveLength(1)
    expect((await t.app.http.inject({ url: `/api/files/${fileId}` })).statusCode).not.toBe(200)
    await approve(true)
    await expect(
      company.owner.call(stockApi.removeRecipePhoto, { params: { id: added.photos[0]?.id ?? '' } }),
    ).rejects.toMatchObject({ code: 'recipe_locked' })
  })
})
