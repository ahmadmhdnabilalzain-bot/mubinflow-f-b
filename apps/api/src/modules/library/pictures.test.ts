import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { catalogApi, identityApi, libraryApi } from '@mubinflow/contracts'
import sharp from 'sharp'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { saveFile } from '../../platform/files.ts'
import { freshenPictures } from './application/pictures.ts'
import { fetched } from './application/shared.ts'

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

it('puts a photo fetched later on items that have none, and leaves own pictures', async () => {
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
  // A photo the owner takes off stays off.
  await t.as(company, (ctx) =>
    ctx.tx.updateTable('catalog.item').set({ imageFileId: null }).where('name', '=', 'Hummus').execute(),
  )
  expect(await run()).toBe(0)
  await t.as(company, (ctx) =>
    ctx.tx
      .updateTable('catalog.item')
      .set({ imageFileId: after.Hummus?.picture?.fileId ?? null })
      .where('name', '=', 'Hummus')
      .execute(),
  )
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

const upload = (owner: TestCompany, more: { isPublic?: boolean; width?: number; shade?: string } = {}) =>
  t.as(owner, async (ctx) => {
    const data = await sharp({
      create: { width: more.width ?? 1_600, height: 900, channels: 3, background: more.shade ?? '#303030' },
    })
      .png()
      .toBuffer()
    const saved = await saveFile(ctx, {
      data,
      mime: 'image/png',
      origin: 'own_photo',
      isPublic: more.isPublic ?? true,
    })
    return saved.id
  })

const sizeAndShade = async (fileId: string) => {
  const image = sharp(await t.app.services.files.read(fileId))
  const { width, height } = await image.metadata()
  const { channels } = await image.stats()
  return { width, height, shade: Math.round(channels[0]?.mean ?? 0) }
}

it('crops a photo square and lifts a dim one, keeping the original', async () => {
  const fileId = await upload(company)
  const prepared = await company.owner.call(libraryApi.preparePhoto, { body: { fileId } })
  const after = await sizeAndShade(prepared.fileId)
  expect([after.width, after.height]).toEqual([900, 900])
  expect(after.shade).toBeGreaterThan(52)
  expect(await sizeAndShade(fileId)).toMatchObject({ width: 1_600, height: 900 })
})

it('makes no public copy of a private file or of another company’s', async () => {
  const secret = await upload(company, { isPublic: false })
  await expect(
    company.owner.call(libraryApi.preparePhoto, { body: { fileId: secret } }),
  ).rejects.toMatchObject({ status: 404 })
  const other = await t.company()
  await expect(
    company.owner.call(libraryApi.preparePhoto, { body: { fileId: await upload(other) } }),
  ).rejects.toMatchObject({ status: 404 })
})

it('gives several items their photos at once, by file name', async () => {
  const all = await items()
  const matches = await company.owner.call(libraryApi.matchPhotos, {
    body: { brandId, names: ['HUMMUS.jpg', 'فلافل.jpg', 'IMG_1.jpg'] },
  })
  expect(matches.map((m) => m.itemId)).toEqual([all.Hummus?.id, all.Falafel?.id, null])
  const fileId = await upload(company, { shade: '#a06040' })
  await company.owner.call(libraryApi.applyPhotos, {
    body: { photos: [{ itemId: all.Falafel?.id ?? '', fileId }] },
  })
  const after = await items()
  expect(after.Falafel?.picture).toMatchObject({ origin: 'own' })
  expect(after.Falafel?.picture?.fileId).not.toBe(all.Falafel?.picture?.fileId)
  // The nightly job afterwards leaves the owner's photo alone.
  expect(await run()).toBe(0)
})
