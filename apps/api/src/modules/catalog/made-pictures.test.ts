import { aiApi, catalogApi, guestOrderingApi, type MadePictureSettings } from '@mubinflow/contracts'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { shopVisitor } from '../../../test/guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { runAiJobs } from '../../platform/ai/ask.ts'
import { saveFile } from '../../platform/files.ts'
import { picturePrompt, STYLE_VERSION } from './domain/house-style.ts'
import { falWait } from './infrastructure/image-fal.ts'
import { setImageFetch } from './infrastructure/image-maker.ts'
import { type PictureReply, pictureStandIn } from './infrastructure/image-stand-in.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let small: Buffer
let next: PictureReply[] = []
const service = pictureStandIn((asked) => next.shift() ?? { pictures: Array(asked.count).fill(small) })

const settings: MadePictureSettings = {
  enabled: true,
  provider: 'gemini',
  style: 'evening',
  perDish: 3,
  editModel: null,
}
const set = (change: Partial<MadePictureSettings> = {}) =>
  company.owner.call(catalogApi.saveMadePictures, { body: { ...settings, ...change } })

beforeAll(async () => {
  falWait.ms = 1
  small = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#853' } })
    .png()
    .toBuffer()
  setImageFetch(service.fetcher)
  t = await createTestApp({
    env: {
      MF_AI_GEMINI_KEY: 'seller-gemini-key',
      MF_AI_FAL_KEY: 'seller-fal-key',
      MF_AI_IMAGE_MODELS: '{"gemini":"banana-test","fal":"fal-ai/test/draw"}',
      // Ten cents a picture for gemini: 36.725 fils.
      MF_AI_PRICES:
        '{"banana-test":{"input":0,"output":0,"image":0.1},"fal-ai/test/draw":{"input":0,"output":0,"image":0.05},"fal-ai/test/edit":{"input":0,"output":0,"image":0.05}}',
    },
  })
  company = await t.company()
  menu = await seedMenu(t, company)
  await company.owner.call(guestOrderingApi.saveShop, { body: { enabled: true } })
  await t.drainEvents()
})
afterAll(async () => {
  setImageFetch(null)
  await t.close()
})

const page = () => company.owner.call(catalogApi.madePictures)
const entry = async (id: string) => {
  const found = (await page()).items.find((i) => i.itemId === id)
  if (!found) throw new Error('No such item')
  return found
}
const work = () => runAiJobs(t.app.services)
const make = async (...itemIds: string[]) => {
  const done = await company.owner.call(catalogApi.makePictures, { body: { itemIds } })
  await work()
  return done
}
const approve = (id: string, fileId: string) =>
  company.owner.call(catalogApi.approvePicture, { params: { id }, body: { fileId } })
const refuse = (id: string) => company.owner.call(catalogApi.refusePicture, { params: { id } })
const guestItem = async (id: string) => {
  const guest = await shopVisitor(t, company.branchId)
  return (await guest.call(guestOrderingApi.menu)).items.find((i) => i.id === id)
}
const publicly = async (fileId: string) =>
  (await t.app.http.inject({ url: `/api/files/${fileId}` })).statusCode
const spent = async () => (await company.owner.call(aiApi.state)).spentFils

const ownPhoto = async (id: string) => {
  const data = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#fff' } })
    .png()
    .toBuffer()
  const { id: fileId } = await t.as(company, (ctx) =>
    saveFile(ctx, { data, mime: 'image/png', origin: 'own_photo', isPublic: true }),
  )
  const { id: _, ...item } = await company.owner.call(catalogApi.getItem, { params: { id } })
  await company.owner.call(catalogApi.updateItem, {
    params: { id },
    body: { ...item, picture: { fileId, origin: 'own' } } as never,
  })
  return fileId
}

describe('the house style', () => {
  it('asks every dish of a menu for the same light, surface and crop, and for no text or people', () => {
    const a = picturePrompt('daylight', { name: 'Hummus', description: 'Chickpeas\nand tahini' })
    const b = picturePrompt('daylight', { name: 'Falafel', description: null })
    const shared = a.slice(a.indexOf('Camera'))
    expect(b.endsWith(shared)).toBe(true)
    expect(a).toContain('Hummus: Chickpeas and tahini.')
    expect(shared).toContain('No text, no letters, no logo, no watermark, no people')
    expect(picturePrompt('evening', { name: 'Falafel', description: null })).not.toBe(b)
  })
})

describe('pictures made by an image model', () => {
  it('are off until switched on, and say what a picture costs before any is made', async () => {
    const before = await page()
    expect(before).toMatchObject({ problem: null, canImprove: true, usedFils: 0 })
    expect(before.settings.enabled).toBe(false)
    expect(before.pricePerPictureFils).toBeCloseTo(36.725, 2)
    await expect(make(menu.items.latte)).rejects.toMatchObject({ code: 'made_pictures_off' })
    expect(service.asked).toHaveLength(0)
    await set()
  })

  it('come as several proposals in the venue’s style, which nobody outside sees until one is approved', async () => {
    const id = menu.items.latte
    expect(await make(id)).toEqual({ queued: 1 })
    const asked = service.asked.splice(0)
    expect(asked).toHaveLength(3)
    expect(asked[0]).toMatchObject({
      provider: 'gemini',
      model: 'banana-test',
      key: 'seller-gemini-key',
      photo: false,
    })
    expect(asked[0]?.prompt).toContain('Latte')
    expect(asked[0]?.prompt).toContain('dark wooden table')
    const { drafts } = await entry(id)
    expect(drafts).toHaveLength(3)
    for (const draft of drafts) expect(await publicly(draft)).not.toBe(200)
    expect((await guestItem(id))?.imageFileId ?? null).toBeNull()
    expect(await spent()).toBeCloseTo(3 * 36.725, 1)

    await approve(id, drafts[1] as string)
    const seen = await guestItem(id)
    expect(seen?.pictureMade).toBe(true)
    expect(await publicly(seen?.imageFileId ?? '')).toBe(200)
    expect(await entry(id)).toMatchObject({ shows: 'made', drafts: [] })
    await expect(approve(id, drafts[0] as string)).rejects.toMatchObject({ code: 'picture_changed' })
    const record = await t.as(company, (ctx) =>
      ctx.tx
        .selectFrom('catalog.picture')
        .selectAll()
        .where('fileId', '=', seen?.imageFileId ?? '')
        .executeTakeFirst(),
    )
    expect(record).toMatchObject({
      origin: 'ai',
      provider: 'gemini',
      model: 'banana-test',
      style: 'evening',
      styleVersion: STYLE_VERSION,
    })
  })

  it('can be taken off again', async () => {
    const id = menu.items.latte
    await refuse(id)
    expect(await entry(id)).toMatchObject({ shows: 'nothing' })
    expect((await guestItem(id))?.pictureMade).toBeUndefined()
  })

  it('are made for a whole batch or not at all, by the month’s limit', async () => {
    const state = await company.owner.call(aiApi.state)
    // Room for one more dish of three, not for two.
    await company.owner.call(aiApi.save, {
      body: { ...state.settings, monthlyLimitFils: Math.ceil(state.spentFils + 4 * 36.725) },
    })
    const ids = [menu.items.latte, menu.items.steak]
    await expect(make(...ids)).rejects.toMatchObject({ code: 'ai_limit_reached' })
    expect(service.asked).toHaveLength(0)
    expect((await entry(menu.items.latte)).making).toBe(false)
    await company.owner.call(aiApi.save, { body: { ...state.settings, monthlyLimitFils: 100_000 } })
  })

  it('are asked once for a dish that is already waiting, and pictures that failed cost nothing', async () => {
    const id = menu.items.steak
    const before = await spent()
    await company.owner.call(catalogApi.makePictures, { body: { itemIds: [id] } })
    expect((await entry(id)).making).toBe(true)
    await expect(company.owner.call(catalogApi.makePictures, { body: { itemIds: [id] } })).resolves.toEqual({
      queued: 0,
    })
    next = [{ status: 401 }]
    await work()
    expect(await entry(id)).toMatchObject({ making: false, drafts: [], problem: 'wrong_key' })
    expect(await spent()).toBe(before)
    service.asked.splice(0)

    // Two of three come back: two are offered and two are paid for.
    next = [{ pictures: [small] }, { refused: true }, { pictures: [small] }]
    await make(id)
    expect((await entry(id)).drafts).toHaveLength(2)
    expect((await spent()) - before).toBeCloseTo(2 * 36.725, 1)
    await refuse(id)
    expect((await entry(id)).drafts).toHaveLength(0)
    service.asked.splice(0)
  })

  it('never write a key or what was sent into the job that failed', async () => {
    const jobs = await t.as(company, (ctx) => ctx.tx.selectFrom('platform.aiJob').selectAll().execute())
    expect(JSON.stringify(jobs)).not.toContain('seller-gemini-key')
  })

  it('come from fal.ai through its queue, from its own addresses only', async () => {
    await set({ provider: 'fal', perDish: 2 })
    const id = menu.items.steak
    await make(id)
    expect(service.asked.splice(0)).toMatchObject([
      { provider: 'fal', model: 'fal-ai/test/draw', key: 'seller-fal-key', count: 2, photo: false },
    ])
    expect((await entry(id)).drafts).toHaveLength(2)
    next = [{ refused: true }]
    await make(id)
    // The proposals from before are still there to choose from.
    expect((await entry(id)).drafts).toHaveLength(2)
    await refuse(id)
    service.asked.splice(0)
  })

  it('never replace a photo of the venue’s own, also one added while proposals waited', async () => {
    await set()
    const id = menu.items.steak
    await make(id)
    const draft = (await entry(id)).drafts[0] as string
    await ownPhoto(id)
    expect((await entry(id)).shows).toBe('own')
    await expect(approve(id, draft)).rejects.toMatchObject({ code: 'has_photo' })
    await expect(make(id)).rejects.toMatchObject({ code: 'has_photo' })
    await refuse(id)
    service.asked.splice(0)
  })

  it('can improve the venue’s photo, sending the photo and keeping the original', async () => {
    const id = menu.items.steak
    const original = await ownPhoto(id)
    await company.owner.call(catalogApi.improvePicture, { params: { id } })
    await work()
    const asked = service.asked.splice(0)
    expect(asked[0]?.photo).toBe(true)
    expect(asked[0]?.prompt).toContain('exactly as they are')
    const { drafts } = await entry(id)
    await approve(id, drafts[0] as string)
    expect(await entry(id)).toMatchObject({ shows: 'made' })
    // A model has worked on it, so guests are told and delivery apps do not get it.
    expect((await guestItem(id))?.pictureMade).toBe(true)
    await refuse(id)
    expect(await entry(id)).toMatchObject({ shows: 'own', fileId: original })
  })

  it('need a model that improves photos before fal can do it', async () => {
    await set({ provider: 'fal' })
    expect((await page()).canImprove).toBe(false)
    await expect(
      company.owner.call(catalogApi.improvePicture, { params: { id: menu.items.steak } }),
    ).rejects.toMatchObject({ code: 'no_edit_model' })
    await set({ provider: 'fal', editModel: 'fal-ai/test/edit' })
    await company.owner.call(catalogApi.improvePicture, { params: { id: menu.items.steak } })
    await work()
    expect(service.asked.splice(0)).toMatchObject([{ model: 'fal-ai/test/edit', photo: true }])
  })

  it('are not for waiters', async () => {
    const waiter = await t.person(company, 'waiter')
    await expect(waiter.call(catalogApi.madePictures)).rejects.toMatchObject({ status: 403 })
    await expect(
      waiter.call(catalogApi.makePictures, { body: { itemIds: [menu.items.latte] } }),
    ).rejects.toMatchObject({ status: 403 })
  })
})
