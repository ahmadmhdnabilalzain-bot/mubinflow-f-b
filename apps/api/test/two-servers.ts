import type { AddressInfo } from 'node:net'
import { type SaleInput, syncApi } from '@mubinflow/contracts'
import { sql } from 'kysely'
import { feeProfile, issueInvoice } from '../src/modules/tax/index.ts'
import { withSystem } from '../src/platform/db.ts'
import { createCable } from './cable.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'

/** Waits for what happens in the background. */
export async function until(what: string, check: () => Promise<boolean>, ms = 15_000): Promise<void> {
  const end = Date.now() + ms
  while (!(await check())) {
    if (Date.now() > end) throw new Error(`Still waiting for: ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 40))
  }
}

/** What a server knows about its line and what is stuck, for when a test waits in vain. */
async function explain(t: TestApp): Promise<Record<string, unknown[]>> {
  return withSystem(t.app.services.db, async (tx) => {
    const rows = async (query: string) => (await sql.raw(query).execute(tx)).rows
    return {
      peers: await rows(
        'select kind, state, acked_position, received_position, last_seen_at, last_error, now() from platform.sync_peer',
      ),
      waiting: await rows('select table_name, error, attempts from platform.sync_waiting'),
      conflicts: await rows('select table_name, row_id, reason from platform.sync_conflict'),
      log: await rows(
        'select seq, txid::text, table_name, op, row_id, row_version, origin_node from platform.change_log order by seq desc limit 15',
      ),
      events: await rows(
        "select status, attempts, last_error from platform.event_delivery where status <> 'done' limit 10",
      ),
      working: await rows(
        "select state, now() - xact_start as since, left(query, 90) as query from pg_stat_activity where datname = current_database() and state <> 'idle' and pid <> pg_backend_pid()",
      ),
    }
  })
}

export const linkOf = (t: TestApp) => t.anonymous().call(syncApi.link)

/** A cloud with one company and its menu, and a fresh venue server with a cable between them. */
export async function createTwoServers(
  branch: Parameters<TestApp['company']>[0] = {},
  options: {
    venueStatusDir?: string
    cloudEnv?: Record<string, string>
    venueEnv?: Record<string, string>
  } = {},
) {
  const [cloud, venue] = await Promise.all([
    createTestApp({ env: options.cloudEnv }),
    createTestApp({ nodeKind: 'venue', statusDir: options.venueStatusDir, env: options.venueEnv }),
  ])
  const company = await cloud.company(branch)
  const menu = await seedMenu(cloud, company)
  await cloud.app.http.listen({ port: 0, host: '127.0.0.1' })
  const cable = await createCable((cloud.app.http.server.address() as AddressInfo).port)
  await cloud.app.startBackground()
  await venue.app.startBackground()
  return {
    cloud,
    venue,
    company,
    menu,
    cable,
    async connect(): Promise<void> {
      const { code } = await company.owner.call(syncApi.connectVenue, {
        params: { branchId: company.branchId },
        body: { name: 'Back office PC' },
      })
      await venue.anonymous().call(syncApi.linkToCloud, { body: { cloudUrl: cable.url, code } })
      await until('the venue to go live', async () => (await linkOf(venue)).state === 'live')
    },
    async unplug(): Promise<void> {
      cable.unplug()
      await until('the venue to notice', async () => !(await linkOf(venue)).online)
      await until('the cloud to notice', async () =>
        (await company.owner.call(syncApi.listServers)).every((server) => !server.online),
      )
    },
    /** Both sides have sent and received everything. */
    async settled(): Promise<void> {
      let link: unknown
      await until('both servers to be in step', async () => {
        const state = await linkOf(venue)
        link = state
        return state.online && state.unsent === 0
      }).catch((error: Error) => {
        throw new Error(`${error.message}, but the line says ${JSON.stringify(link)}`)
      })
    },
    /** Waits until something holds on both sides, and says what each of them knows if it never does. */
    async both(what: string, check: (t: TestApp) => Promise<boolean>): Promise<void> {
      await until(what, async () => (await check(cloud)) && (await check(venue))).catch(
        async (error: Error) => {
          const [there, here] = [await explain(cloud), await explain(venue)]
          throw new Error(
            `${error.message}\nCloud ${(await check(cloud)) ? 'has' : 'lacks'} it: ${JSON.stringify(there)}\nVenue ${(await check(venue)) ? 'has' : 'lacks'} it: ${JSON.stringify(here)}`,
          )
        },
      )
    },
    async close(): Promise<void> {
      await venue.close()
      await cable.close()
      await cloud.close()
    },
  }
}

/** Everything a server knows about the company, without rows that are only meant for where they were made. */
export async function everything(t: TestApp, company: TestCompany): Promise<Record<string, unknown[]>> {
  const names = await withSystem(t.app.services.db, (tx) =>
    tx
      .selectFrom('platform.tableRegistry')
      .select(['tableName', 'sync'])
      .where('sync', '<>', 'none')
      .orderBy('tableName')
      .execute(),
  )
  const content: Record<string, unknown[]> = {}
  for (const { tableName, sync } of names) {
    const { rows } = await t.as(company, ({ tx }) =>
      sql<{
        row: Record<string, unknown>
      }>`select to_jsonb(t) as row from ${sql.table(tableName)} t order by id`.execute(tx),
    )
    content[tableName] = rows.map((r) => r.row).filter((r) => sync === 'both' || r.branch_id !== null)
  }
  return content
}

/** Sells one dish for cash, the short way: straight to the invoice. */
export function sell(t: TestApp, company: TestCompany, amountFils: number, guestId: string | null = null) {
  const sale: Omit<SaleInput, 'feeProfile'> = {
    checkId: crypto.randomUUID(),
    orderId: null,
    orderNumber: null,
    channel: 'waiter',
    guestId,
    staffId: null,
    tableName: null,
    covers: null,
    buyer: null,
    lines: [
      {
        lineId: crypto.randomUUID(),
        menuItemId: null,
        name: 'Margherita',
        nameAr: null,
        type: 'food',
        qty: 1_000,
        soldBy: 'portion',
        unitPriceFils: amountFils,
        options: [],
        grossFils: amountFils,
        discountFils: 0,
        amountFils,
        vatCategory: 'S',
        chargeable: true,
      },
    ],
    payments: [{ paymentId: crypto.randomUUID(), method: 'cash', amountFils, tipFils: 0 }],
  }
  return t.as(company, async (ctx) =>
    issueInvoice(ctx, { ...sale, feeProfile: await feeProfile(ctx, { channel: 'waiter' }) }),
  )
}

export const invoiceNumbers = (t: TestApp, company: TestCompany) =>
  t
    .as(company, (ctx) => ctx.tx.selectFrom('tax.invoice').select('number').orderBy('number').execute())
    .then((rows) => rows.map((r) => r.number))
