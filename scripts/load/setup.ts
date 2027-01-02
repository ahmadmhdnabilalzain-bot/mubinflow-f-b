/**
 * A company with its branches, menu, tables, staff and screens, made through the same endpoints the screens use. Only
 * the menu and the tables are written straight into the database: a hundred dishes one by one would tell nothing.
 */
import { floorApi, identityApi, paymentsApi } from '@mubinflow/contracts'
import { buildApp } from '../../apps/api/src/app.ts'
import { SYSTEM_ACTOR } from '../../apps/api/src/platform/actor.ts'
import { loadConfig } from '../../apps/api/src/platform/config.ts'
import { runAs } from '../../apps/api/src/platform/http.ts'
import { Client } from '../../apps/api/src/platform/local-client.ts'
import { seedMenu } from '../../apps/api/test/menu-fixture.ts'

export type Job = 'till' | 'waiter' | 'kitchen' | 'host' | 'manager'

export interface Screen {
  job: Job
  token: string
  deviceToken: string
}

export interface Branch {
  id: string
  screens: Screen[]
  /** Tables waiters open orders on, and tables with a code that guests scan. */
  tables: string[]
  guestTables: { id: string; code: string }[]
}

export interface Dish {
  id: string
  options: { optionId: string; qty: number }[]
}

export interface Company {
  companyId: string
  ownerToken: string
  branches: Branch[]
  dishes: Dish[]
}

/** Fifteen screens as a busy branch has them. Asking for more or fewer repeats the list. */
const SCREENS: Job[] = [
  'till',
  ...Array<Job>(7).fill('waiter'),
  ...Array<Job>(5).fill('kitchen'),
  'host',
  'manager',
]
const ROLE = {
  till: 'cashier',
  waiter: 'waiter',
  kitchen: 'kitchen',
  host: 'host',
  manager: 'manager',
} as const
const DEVICE = { till: 'till', waiter: 'waiter', kitchen: 'kitchen', host: 'door', manager: 'till' } as const

const EXTRA_SECTIONS = ['Starters', 'Salads', 'Grill', 'Mains', 'Rice', 'Breads', 'Desserts', 'Juices']
const DISHES_PER_SECTION = 14

export async function setUp(
  databaseUrl: string,
  dataDir: string,
  size: { branches: number; screens: number; tables: number; guestTables: number },
  say: (text: string) => void,
): Promise<Company> {
  const app = await buildApp(
    loadConfig({
      ...process.env,
      NODE_ENV: 'test',
      MF_DATABASE_URL: databaseUrl,
      MF_DATA_DIR: dataDir,
      MF_LOG_LEVEL: 'error',
    }),
  )
  try {
    await app.http.ready()
    const signedUp = await new Client(app).call(identityApi.signUp, {
      body: {
        companyName: 'Load Kitchen',
        ownerName: 'Huda',
        email: `load-${Date.now()}@example.com`,
        password: 'correct horse battery',
        branch: { name: 'Branch 1', emirate: 'DXB', venueTypes: ['restaurant'] },
      },
    })
    const me = await new Client(app, { token: signedUp.token }).call(identityApi.me)
    const first = me.branches[0]
    if (!first) throw new Error('No branch after signing up')
    const companyId = me.company.id
    const owner = new Client(app, { token: signedUp.token, branchId: first.id })
    await owner.call(identityApi.updateCompany, {
      body: {
        name: 'Load Kitchen',
        legalName: 'Load Kitchen LLC',
        legalNameAr: 'لود كيتشن ذ.م.م',
        trn: '100000000000003',
        language: 'en',
      },
    })

    const as = <T>(branchId: string, work: Parameters<typeof runAs<T>>[2]) =>
      runAs(app.services, { companyId, branchId, actor: SYSTEM_ACTOR }, work)
    const menu = await seedMenu(
      { as: <T>(_: unknown, work: Parameters<typeof runAs<T>>[2]) => as(first.id, work) } as never,
      { companyId, branchId: first.id } as never,
    )
    const more = await as(first.id, async (ctx) => {
      const ids: string[] = []
      for (const [s, name] of EXTRA_SECTIONS.entries()) {
        const sectionId = ctx.newId()
        await ctx.tx
          .insertInto('catalog.section')
          .values({ id: sectionId, companyId, menuId: menu.menuId, name, position: s + 1 })
          .execute()
        for (let i = 0; i < DISHES_PER_SECTION; i++) {
          const id = ctx.newId()
          ids.push(id)
          await ctx.tx
            .insertInto('catalog.item')
            .values({
              id,
              companyId,
              brandId: menu.brandId,
              name: `${name} ${i + 1}`,
              nameAr: `طبق ${i + 1}`,
              description: 'Made to order with fresh herbs, olive oil and lemon.',
              priceFils: 1_500 + ((s * 7 + i * 3) % 40) * 100,
              prepArea: s === 2 ? 'grill' : s === 7 ? 'bar' : 'hot',
              allergensConfirmed: true,
            })
            .execute()
          await ctx.tx
            .insertInto('catalog.sectionItem')
            .values({ id: ctx.newId(), companyId, sectionId, itemId: id, position: i })
            .execute()
        }
      }
      return ids
    })
    const dishes: Dish[] = [
      ...more.map((id) => ({ id, options: [] })),
      { id: menu.items.margherita, options: [{ optionId: menu.options.Regular as string, qty: 1 }] },
      { id: menu.items.latte, options: [{ optionId: menu.options['Full fat'] as string, qty: 1 }] },
    ]

    const branches: Branch[] = []
    for (let b = 0; b < size.branches; b++) {
      const branchId =
        b === 0
          ? first.id
          : (
              await owner.call(identityApi.createBranch, {
                body: { name: `Branch ${b + 1}`, emirate: 'DXB', venueTypes: ['restaurant'] },
              })
            ).id
      const office = new Client(app, { token: signedUp.token, branchId })
      const ids = await as(branchId, async (ctx) => {
        const areaId = ctx.newId()
        await ctx.tx
          .insertInto('floor.area')
          .values({
            id: areaId,
            companyId,
            branchId,
            name: 'Dining room',
            nameAr: 'صالة الطعام',
            position: 0,
          })
          .execute()
        const made: string[] = []
        for (let t = 0; t < size.tables + size.guestTables; t++) {
          const id = ctx.newId()
          made.push(id)
          await ctx.tx
            .insertInto('floor.diningTable')
            .values({
              id,
              companyId,
              branchId,
              areaId,
              name: String(t + 1),
              seats: 4,
              kind: 'table',
              qrToken: `load-${id}`,
            })
            .execute()
        }
        return made
      })
      const cards = await office.call(floorApi.qrCards)
      const guestTables = ids.slice(size.tables).map((id) => {
        const url = cards.find((c) => c.tableId === id)?.url ?? ''
        return { id, code: url.split('/t/')[1] ?? '' }
      })

      const screens: Screen[] = []
      for (let n = 0; n < size.screens; n++) {
        const job = SCREENS[n % SCREENS.length] as Job
        const pin = String(1_000 + n * 7 + 1)
        const user = await owner.call(identityApi.createUser, {
          body: {
            name: `${job} ${b + 1}-${n + 1}`,
            pin,
            roles: [{ branchId, builtinRole: ROLE[job], roleId: null }],
          },
        })
        const { pairingCode } = await office.call(identityApi.createDevice, {
          body: { name: `${job} ${n + 1}`, kind: DEVICE[job] },
        })
        const { deviceToken } = await new Client(app).call(identityApi.pairDevice, {
          body: { code: pairingCode },
        })
        const { token } = await new Client(app, { deviceToken }).call(identityApi.pinLogin, {
          body: { userId: user.id, pin },
        })
        screens.push({ job, token, deviceToken })
      }
      const till = screens.find((s) => s.job === 'till')
      if (till) {
        await new Client(app, { ...till, branchId }).call(paymentsApi.openShift, {
          body: { drawer: 'Till 1', floatFils: 50_000 },
        })
      }
      branches.push({ id: branchId, screens, tables: ids.slice(0, size.tables), guestTables })
      if ((b + 1) % 5 === 0) say(`  ${b + 1} branches set up`)
    }
    // Everything the setting up announced is dealt with before the evening starts.
    while ((await app.worker.deliverNext()) !== 'idle');
    return { companyId, ownerToken: signedUp.token, branches, dishes }
  } finally {
    await app.close()
  }
}
