import { catalogApi, guestOrderingApi } from '@mubinflow/contracts'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { shopVisitor } from '../../../test/guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { saveFile } from '../../platform/files.ts'
import { imageMaker } from './infrastructure/image-maker.ts'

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

const page = () => company.owner.call(catalogApi.madePictures)
const entry = async (id: string) => (await page()).items.find((i) => i.itemId === id)
const make = (id: string) => company.owner.call(catalogApi.makePicture, { params: { id } })
const approve = (id: string, fileId: string) =>
  company.owner.call(catalogApi.approvePicture, { params: { id }, body: { fileId } })
const guestItem = async (id: string) => {
  const guest = await shopVisitor(t, company.branchId)
  return (await guest.call(guestOrderingApi.menu)).items.find((i) => i.id === id)
}
const publicly = async (fileId: string) =>
  (await t.app.http.inject({ url: `/api/files/${fileId}` })).statusCode

describe('pictures made by a computer', () => {
  it('are off until switched on', async () => {
    expect(await page()).toMatchObject({ enabled: false, canMake: true })
    await expect(make(menu.items.latte)).rejects.toMatchObject({ code: 'made_pictures_off' })
    await company.owner.call(catalogApi.saveMadePictures, { body: { enabled: true } })
  })

  it('are seen by nobody outside until a person approves the one they looked at', async () => {
    const id = menu.items.latte
    const first = (await make(id)).fileId
    expect(await publicly(first)).not.toBe(200)
    expect((await guestItem(id))?.imageFileId ?? null).toBeNull()

    const second = (await make(id)).fileId
    await expect(approve(id, first)).rejects.toMatchObject({ code: 'picture_changed' })
    await approve(id, second)
    const seen = await guestItem(id)
    expect(seen?.pictureMade).toBe(true)
    expect(await publicly(seen?.imageFileId ?? '')).toBe(200)
    expect(await entry(id)).toMatchObject({ shows: 'made', draftFileId: null })
  })

  it('are refused for a dish with its own photo, also one added while a picture waited', async () => {
    const id = menu.items.steak
    const draft = (await make(id)).fileId
    const own = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#fff' } })
      .png()
      .toBuffer()
    const { id: fileId } = await t.as(company, (ctx) =>
      saveFile(ctx, { data: own, mime: 'image/png', origin: 'own_photo', isPublic: true }),
    )
    const { id: _, ...item } = await company.owner.call(catalogApi.getItem, { params: { id } })
    await company.owner.call(catalogApi.updateItem, {
      params: { id },
      body: { ...item, picture: { fileId, origin: 'own' } } as never,
    })
    expect(await entry(id)).toBeUndefined()
    await expect(approve(id, draft)).rejects.toMatchObject({ code: 'has_photo' })
    await expect(make(id)).rejects.toMatchObject({ code: 'has_photo' })
  })

  it('can be taken off again', async () => {
    const id = menu.items.latte
    await company.owner.call(catalogApi.refusePicture, { params: { id } })
    expect(await entry(id)).toMatchObject({ shows: 'nothing' })
    expect((await guestItem(id))?.pictureMade).toBeUndefined()
  })

  it('has no stand-in on a live system', () => {
    expect(imageMaker({ config: { env: 'production' } } as never)).toBeNull()
  })

  it('is not for waiters', async () => {
    const waiter = await t.person(company, 'waiter')
    await expect(waiter.call(catalogApi.madePictures)).rejects.toMatchObject({ status: 403 })
  })
})
