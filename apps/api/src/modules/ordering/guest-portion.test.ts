import { guestOrderingApi as api, catalogApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { phoneAt } from '../../../test/guest-fixture.ts'
import { type Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

/** Portion truth: how much comes, said before it is ordered. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
})
afterAll(() => t.close())

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

async function upload(client: Client, query = ''): Promise<string> {
  const boundary = 'x'.repeat(20)
  const response = await t.app.http.inject({
    method: 'POST',
    url: `/api/files${query}`,
    headers: {
      authorization: `Bearer ${client.token}`,
      'content-type': `multipart/form-data; boundary=${boundary}`,
    },
    payload: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\ncontent-disposition: form-data; name="file"; filename="f.png"\r\ncontent-type: image/png\r\n\r\n`,
      ),
      PNG,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  })
  return response.json().id
}

const save = async (more: Record<string, unknown>) => {
  const detail = await company.owner.call(catalogApi.getItem, { params: { id: menu.items.margherita } })
  await company.owner.call(catalogApi.updateItem, {
    params: { id: menu.items.margherita },
    body: { ...detail, ...more } as never,
  })
}
const shown = async () => {
  const guest = await phoneAt(t, company, tables.T1 ?? '')
  const items = (await guest.call(api.menu)).items
  return items.find((i) => i.id === menu.items.margherita) ?? expect.fail('not on the menu')
}

describe('portion truth', () => {
  it('says nothing until the owner does', async () => {
    const dish = await shown()
    expect(dish).not.toHaveProperty('portionGrams')
    expect(dish).not.toHaveProperty('serves')
  })

  it('tells the guest the weight, the pieces and for how many, with the photo for size', async () => {
    const sizePhotoFileId = await upload(company.owner, '?public=true')
    await save({ portionGrams: 420, pieces: 8, serves: 2, sizePhotoFileId })
    expect(await shown()).toMatchObject({ portionGrams: 420, pieces: 8, serves: 2, sizePhotoFileId })
    // A later change of something else keeps it, and so does a copy.
    await save({
      priceFils: 4_600,
      portionGrams: undefined,
      pieces: undefined,
      serves: undefined,
      sizePhotoFileId: undefined,
    })
    expect((await shown()).portionGrams).toBe(420)
    const copy = await company.owner.call(catalogApi.copyItem, { params: { id: menu.items.margherita } })
    expect(await company.owner.call(catalogApi.getItem, { params: { id: copy.id } })).toMatchObject({
      portionGrams: 420,
      sizePhotoFileId,
    })
    // Emptied, it is gone.
    await save({ portionGrams: null, sizePhotoFileId: null })
    const after = await shown()
    expect(after).not.toHaveProperty('portionGrams')
    expect(after).not.toHaveProperty('sizePhotoFileId')
    expect(after.pieces).toBe(8)
  })

  it('takes only a picture a guest is allowed to see', async () => {
    const private_ = await upload(company.owner)
    await expect(save({ sizePhotoFileId: private_ })).rejects.toMatchObject({ code: 'not_a_picture' })
  })
})
