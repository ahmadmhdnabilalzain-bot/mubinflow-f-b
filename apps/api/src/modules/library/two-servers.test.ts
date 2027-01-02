import { catalogApi, identityApi, type LibraryAddition, libraryApi, stockApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from '../../../test/harness.ts'
import { approveLibraryPictures } from '../../../test/library-photos.ts'
import { createTwoServers, until } from '../../../test/two-servers.ts'

let servers: Awaited<ReturnType<typeof createTwoServers>>
let office: Client
let venue: Client
let brandId: string

const addition = (keys: string[]): LibraryAddition => ({
  brandId,
  menuId: null,
  sectionId: null,
  confirmed: false,
  recipes: true,
  ingredients: [],
  options: true,
  groups: [],
  dishes: keys.map((key) => ({ key, priceFils: 3_000 })),
})

beforeAll(async () => {
  servers = await createTwoServers()
  office = servers.company.owner
  brandId = (await office.call(identityApi.me)).brands[0]?.id ?? ''
  await servers.connect()
  const login = await servers.venue.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  venue = new Client(servers.venue.app, { token: login.token, branchId: servers.company.branchId })
}, 60_000)
afterAll(() => servers.close())

const items = async (who: Client) => (await who.call(catalogApi.listItems)).map((i) => i.name).sort()

describe('the dish library with a server in the venue', () => {
  it('adds dishes at a venue with no line, and the cloud gets them with recipe and picture', async () => {
    await approveLibraryPictures(servers.venue.app.services.config.dataDir, ['hummus'])
    await servers.unplug()
    const added = await venue.call(libraryApi.add, { body: addition(['hummus']) })
    expect(added.recipes).toBe(1)
    servers.cable.plugIn()
    await servers.settled()
    await until('the cloud to have the dish', async () => (await items(office)).includes('Hummus'))
    const id = added.added[0]?.itemId ?? ''
    const recipe = await office.call(stockApi.recipe, { params: { kind: 'item', id } })
    expect(recipe.lines.length).toBe(6)
    const item = await office.call(catalogApi.getItem, { params: { id } })
    await until('the picture in the cloud', async () => {
      const response = await servers.cloud.app.http.inject({ url: `/api/files/${item.picture?.fileId}` })
      return response.statusCode === 200
    })
  }, 60_000)

  it('keeps going when both sides take the same dish while apart', async () => {
    await servers.unplug()
    await venue.call(libraryApi.add, { body: addition(['falafel']) })
    await office.call(libraryApi.add, { body: addition(['falafel']) })
    servers.cable.plugIn()
    await servers.settled()
    // Both are kept, as with any two items typed in apart; nothing waits or is refused.
    for (const side of [office, venue]) {
      await until(
        'both falafels',
        async () => (await items(side)).filter((n) => n === 'Falafel').length === 2,
      )
    }
    // A dish added afterwards goes through on both sides.
    await office.call(libraryApi.add, { body: addition(['fattoush']) })
    await until('the venue to have it', async () => (await items(venue)).includes('Fattoush'))
    const waiting = await servers.venue.as(servers.company, (ctx) =>
      ctx.tx.selectFrom('platform.syncWaiting').select('id').execute(),
    )
    expect(waiting).toEqual([])
  }, 60_000)
})
