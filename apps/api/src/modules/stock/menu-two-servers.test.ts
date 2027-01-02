import {
  stockApi as api,
  purchasingApi as buy,
  catalogApi,
  identityApi,
  orderingApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, it } from 'vitest'
import { Client, type TestApp } from '../../../test/harness.ts'
import { createTwoServers, until } from '../../../test/two-servers.ts'
import { sellableMenu } from '../catalog/index.ts'

/** The menu follows the stock on a server in the venue, without the line, and the cloud agrees afterwards. */

let servers: Awaited<ReturnType<typeof createTwoServers>>
let venue: Client
let shop: string
const milk = crypto.randomUUID()
const supplier = crypto.randomUUID()

const latteOut = (t: TestApp) =>
  t.as(
    servers.company,
    async (ctx) =>
      (await sellableMenu(ctx, { channel: 'table_qr' })).items.find((i) => i.id === servers.menu.items.latte)
        ?.soldOut,
  ) as Promise<boolean | undefined>

const deliver = (who: Client, ml: number) =>
  who.call(buy.receive, {
    branchId: shop,
    body: {
      supplierId: supplier,
      lines: [{ ingredientId: milk, packName: 'Pack', packQty: ml * 1_000, packs: 1_000, priceFils: 500 }],
    },
  })

beforeAll(async () => {
  servers = await createTwoServers()
  const { company } = servers
  shop = company.branchId
  const owner = company.owner
  await owner.call(buy.saveSupplier, { params: { id: supplier }, body: { name: 'Dairy' } })
  await owner.call(api.saveIngredient, {
    params: { id: milk },
    body: { name: 'Milk', category: 'dairy', baseUnit: 'ml' },
  })
  await owner.call(api.saveRecipe, {
    params: { kind: 'item', id: servers.menu.items.latte },
    body: { outputQty: 1_000, lines: [{ ingredientId: milk, qty: 200_000 }] },
  })
  await owner.call(catalogApi.saveSettings, { branchId: shop, body: { autoSoldOut: true } })
  await deliver(owner, 200)
  await servers.cloud.drainEvents()
  await servers.connect()
  const login = await servers.venue.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  venue = new Client(servers.venue.app, { token: login.token, branchId: shop })
}, 60_000)
afterAll(() => servers.close())

describe('a menu following stock with a server in the venue', () => {
  it('goes and comes back in the venue without the line, and the cloud ends up the same', async () => {
    await until('the venue to have the recipe', async () => (await latteOut(servers.venue)) === false)
    await servers.unplug()
    const order = await venue.call(orderingApi.openOrder, { body: { channel: 'counter' } })
    await venue.call(orderingApi.addLines, {
      params: { id: order.id },
      body: {
        lines: [
          {
            menuItemId: servers.menu.items.latte,
            qty: 1_000,
            options: [{ optionId: servers.menu.options['Full fat'] ?? '', qty: 1 }],
          },
        ],
        send: true,
      },
    })
    await until('the latte to go in the venue', async () => (await latteOut(servers.venue)) === true)
    servers.cable.plugIn()
    await servers.settled()
    await until('the cloud to hear of it', async () => (await latteOut(servers.cloud)) === true)
    await servers.unplug()
    await deliver(venue, 1_000)
    await until('the latte to be back in the venue', async () => (await latteOut(servers.venue)) === false)
    servers.cable.plugIn()
    await servers.settled()
    await until('the cloud to agree', async () => (await latteOut(servers.cloud)) === false)
  }, 90_000)
})
