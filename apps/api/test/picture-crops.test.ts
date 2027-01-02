import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { saveFile } from '../src/platform/files.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'

let t: TestApp
let company: TestCompany
beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
})
afterAll(() => t.close())

const upload = async (width: number, height: number) => {
  const data = await sharp({ create: { width, height, channels: 3, background: '#963' } })
    .png()
    .toBuffer()
  return t.as(company, (ctx) =>
    saveFile(ctx, { data, mime: 'image/png', origin: 'own_photo', isPublic: true }),
  )
}
const size = async (id: string, query: string) => {
  const res = await t.app.http.inject({ url: `/api/files/${id}?${query}` })
  expect(res.statusCode).toBe(200)
  const { width, height } = await sharp(res.rawPayload).metadata()
  return [width, height]
}

describe('one photo, cut for each place', () => {
  it('is square for lists, wide for the dish sheet and 4:3 for delivery apps', async () => {
    const { id } = await upload(2000, 1500)
    expect(await size(id, 'w=160&crop=square')).toEqual([160, 160])
    expect(await size(id, 'w=640&crop=wide')).toEqual([640, 360])
    expect(await size(id, 'w=1280&crop=app')).toEqual([1280, 960])
    // The same picture asked without a shape keeps its own.
    expect(await size(id, 'w=640')).toEqual([640, 480])
  })

  it('cuts a small picture to shape without blowing it up', async () => {
    const { id } = await upload(300, 200)
    expect(await size(id, 'w=640&crop=square')).toEqual([200, 200])
    expect(await size(id, 'w=1280&crop=app')).toEqual([266, 200])
    expect((await t.app.http.inject({ url: `/api/files/${id}?crop=round` })).statusCode).toBe(422)
  })
})
