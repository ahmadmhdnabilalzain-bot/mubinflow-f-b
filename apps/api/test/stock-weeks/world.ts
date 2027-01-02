/** A company with two branches that buy, cook, count and move stock, one of them on a server of its own. */
import { catalogApi, identityApi, purchasingApi, stockApi } from '@mubinflow/contracts'
import { seedTables } from '../floor-fixture.ts'
import { Client } from '../harness.ts'
import type { Random } from '../money-day/random.ts'
import { createTwoServers } from '../two-servers.ts'

export const KILO = 1_000_000

export interface Branch {
  name: string
  id: string
  /** The owner on the server that runs this branch. */
  till: Client
  /** The same owner in the cloud, where the books are kept. */
  office: Client
  tables: string[]
}

export async function openWorld(rng: Random) {
  const servers = await createTwoServers()
  const { cloud, venue, company, menu } = servers
  const owner = company.owner
  const clock = {
    set: (iso: string) => {
      cloud.clock.set(iso)
      venue.clock.set(iso)
    },
    now: () => cloud.clock.now(),
  }
  clock.set('2027-01-01T06:00:00Z')

  const second = await owner.call(identityApi.createBranch, {
    body: { name: 'Marina', emirate: 'DXB', venueTypes: ['restaurant'] },
  })
  const inSecond = new Client(cloud.app, {
    token: owner.token ?? '',
    branchId: second.id,
    companyId: company.companyId,
  })

  const supplierIds = [rng.id(), rng.id()]
  for (const [i, id] of supplierIds.entries()) {
    await owner.call(purchasingApi.saveSupplier, {
      params: { id },
      body: { name: `Supplier ${i + 1}`, trn: `1001234567${i}0003` },
    })
  }
  const ingredient = async (name: string, body: object = {}) => {
    const id = rng.id()
    await owner.call(stockApi.saveIngredient, {
      params: { id },
      body: { name, category: 'other', baseUnit: 'g', ...body } as never,
    })
    return id
  }
  const raw = [await ingredient('Flour'), await ingredient('Tomato'), await ingredient('Cheese')]
  const coffee = await ingredient('Coffee beans')
  const sauce = await ingredient('Sauce', { kind: 'prepared', stocked: true })
  const recipe = (kind: 'item' | 'prep', id: string, outputQty: number, lines: [string, number][]) =>
    owner.call(stockApi.saveRecipe, {
      params: { kind, id },
      body: { outputQty, lines: lines.map(([ingredientId, qty]) => ({ ingredientId, qty })) } as never,
    })
  await recipe('prep', sauce, KILO, [[raw[1] as string, 2 * KILO]])
  await recipe('item', menu.items.margherita, 1_000, [
    [raw[0] as string, 250_000],
    [raw[2] as string, 100_000],
    [sauce, 80_000],
  ])
  await recipe('item', menu.items.latte, 1_000, [[coffee, 18_000]])
  // The menu follows the stock in both branches, so dishes come off and go back as the week goes.
  for (const branch of [owner, inSecond]) {
    await branch.call(catalogApi.saveSettings, { body: { autoSoldOut: true } })
  }

  const tablesHere = await seedTables(cloud, company)
  await cloud.drainEvents()
  await servers.connect()
  const login = await venue.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  const inVenue = new Client(venue.app, {
    token: login.token,
    branchId: company.branchId,
    companyId: company.companyId,
  })

  const first: Branch = {
    name: 'Main',
    id: company.branchId,
    till: inVenue,
    office: owner,
    tables: Object.values(tablesHere),
  }
  const other: Branch = { name: 'Marina', id: second.id, till: inSecond, office: inSecond, tables: [] }
  return {
    servers,
    clock,
    menu,
    branches: [first, other] as const,
    supplierIds,
    /** Bought in: delivered, billed and counted. */
    bought: [...raw, coffee],
    sauce,
    all: [...raw, coffee, sauce],
  }
}
export type World = Awaited<ReturnType<typeof openWorld>>
