import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { catalogApi, identityApi, libraryApi } from '@mubinflow/contracts'
import sharp from 'sharp'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { fetched, freshenPictures } from './application/pictures.ts'

/** Which dishes have had a photo fetched, as pictures.json would say after the script has run. */
const photos = vi.hoisted(() => new Set<string>())
vi.mock('@mubinflow/dish-library', async (actual) => {
  const library = await actual<typeof import('@mubinflow/dish-library')>()
  return {
    ...library,
    pictureOf: (dish: Parameters<typeof library.pictureOf>[0]) =>
      photos.has(dish.key)
        ? {
            key: dish.key,
            kind: 'licensed',
            licence: 'CC BY 4.0',
            source: 'https://photos.example/x',
            credit: 'A Cook, CC BY 4.0',
            file: `${dish.key}.png`,
          }
        : library.pictureOf(dish),
  }
})

let t: TestApp
let company: TestCompany
let dir: string
let brandId: string

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  brandId = (await company.owner.call(identityApi.me)).brands[0]?.id ?? ''
  dir = await mkdtemp(path.join(tmpdir(), 'library-pictures-'))
  fetched.dir = dir
  const png = await sharp({ create: { width: 600, height: 600, channels: 3, background: '#a0522d' } })
    .png()
    .toBuffer()
  for (const key of ['hummus', 'falafel']) await writeFile(path.join(dir, `${key}.png`), png)
})
afterAll(async () => {
  await t.close()
  await rm(dir, { recursive: true, force: true })
})

const run = () => t.as(company, (ctx) => freshenPictures(ctx))
const items = async () =>
  Object.fromEntries((await company.owner.call(catalogApi.listItems)).map((i) => [i.name, i]))

it('puts a photo fetched later on items that still show the drawing, and leaves own pictures', async () => {
  const added = await company.owner.call(libraryApi.add, {
    body: {
      brandId,
      menuId: null,
      sectionId: null,
      confirmed: true,
      recipes: false,
      ingredients: [],
      options: false,
      groups: [],
      dishes: [
        { key: 'hummus', priceFils: 2_000 },
        { key: 'falafel', priceFils: 1_800 },
      ],
    },
  })
  // The owner has put their own photo on the falafel.
  const falafel = added.added[1]?.itemId ?? ''
  const own = await t.as(company, async (ctx) => {
    const id = ctx.newId()
    await ctx.tx
      .insertInto('platform.file')
      .values({
        id,
        companyId: ctx.companyId,
        mime: 'image/webp',
        size: 1,
        origin: 'own_photo',
        isPublic: true,
      })
      .execute()
    await ctx.tx.updateTable('catalog.item').set({ imageFileId: id }).where('id', '=', falafel).execute()
    return id
  })
  const before = await items()
  expect(await run()).toBe(0)

  photos.add('hummus')
  photos.add('falafel')
  expect(await run()).toBe(1)
  const after = await items()
  expect(after.Hummus?.picture).toMatchObject({ origin: 'licensed', credit: 'A Cook, CC BY 4.0' })
  expect(after.Hummus?.picture?.fileId).not.toBe(before.Hummus?.picture?.fileId)
  expect(after.Falafel?.picture?.fileId).toBe(own)
  // Running it again changes nothing.
  expect(await run()).toBe(0)
})

it('tells guests who took a photo whose licence asks for it', async () => {
  const { id: menuId } = await company.owner.call(catalogApi.createMenu, {
    body: { brandId, name: 'Menu', nameAr: 'القائمة', channels: [], branchIds: null, schedule: null },
  })
  const { id: sectionId } = await company.owner.call(catalogApi.createSection, {
    params: { id: menuId },
    body: { name: 'Starters', nameAr: 'المقبلات' },
  })
  const all = await items()
  await company.owner.call(catalogApi.addToSection, {
    params: { id: sectionId },
    body: { itemIds: [all.Hummus?.id ?? ''] },
  })
  await company.owner.call(catalogApi.publishMenu, { params: { id: menuId } })
  const menu = await company.owner.call(catalogApi.sellableMenu, { query: { channel: 'waiter' } })
  expect(menu.items.map((i) => [i.name, i.pictureCredit])).toEqual([['Hummus', 'A Cook, CC BY 4.0']])
})
