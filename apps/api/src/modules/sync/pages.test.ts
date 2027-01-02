import { afterEach, expect, it } from 'vitest'
import { createTwoServers, everything, sell, until } from '../../../test/two-servers.ts'
import { PAGE, readChanges } from './infrastructure/change-log.ts'
import { loadSyncTables } from './infrastructure/tables.ts'

const usual = { ...PAGE }
let servers: Awaited<ReturnType<typeof createTwoServers>> | undefined
afterEach(async () => {
  Object.assign(PAGE, usual)
  await servers?.close()
})

const same = async ({ cloud, venue, company }: Awaited<ReturnType<typeof createTwoServers>>) =>
  JSON.stringify(await everything(venue, company)) === JSON.stringify(await everything(cloud, company))

/** Sales whose bookings are made too. */
async function sellSome(t: Parameters<typeof sell>[0], company: Parameters<typeof sell>[1], count: number) {
  const entries = () => t.as(company, ({ tx }) => tx.selectFrom('ledger.entry').select('id').execute())
  const before = (await entries()).length
  for (let i = 0; i < count; i++) await sell(t, company, 1_000 + i)
  await until('the bookings', async () => (await entries()).length >= before + count)
}

it('moves everything although each page ends in the middle of a job', async () => {
  Object.assign(PAGE, { rows: 3, most: 3 })
  servers = await createTwoServers()
  // In the first copy, and later from both sides.
  await sellSome(servers.cloud, servers.company, 3)
  await servers.connect()
  await servers.unplug()
  await sellSome(servers.venue, servers.company, 3)
  servers.cable.plugIn()
  await servers.settled()
  const all = servers
  await until('the same records on both servers', () => same(all))
})

it('sends a sale whole: no page holds an entry without its lines', async () => {
  servers = await createTwoServers()
  await servers.connect()
  await servers.unplug()
  const { venue, company } = servers
  await sellSome(venue, company, 4)
  PAGE.rows = 3
  const pages = await venue.as(company, async ({ tx }) => {
    const tables = await loadSyncTables(tx)
    const found: Awaited<ReturnType<typeof readChanges>>[] = []
    for (let after = 0; ; after = found.at(-1)?.position ?? 0) {
      const page = await readChanges(
        tx,
        tables,
        { after, through: 1_000_000 },
        { kind: 'cloud', ownNode: venue.app.services.nodeId },
      )
      found.push(page)
      if (!page.more) return found
    }
  })
  expect(pages.length).toBeGreaterThan(3)
  let entries = 0
  for (const { changes } of pages) {
    for (const entry of changes.filter((c) => c.table === 'ledger.entry')) {
      entries++
      const lines = changes.filter((c) => c.table === 'ledger.line' && c.data?.entry_id === entry.id)
      expect(lines).toHaveLength(Number(entry.data?.line_count))
    }
    for (const invoice of changes.filter((c) => c.table === 'tax.invoice')) {
      expect(changes.some((c) => c.table === 'tax.invoice_line' && c.data?.invoice_id === invoice.id)).toBe(
        true,
      )
    }
  }
  expect(entries).toBeGreaterThanOrEqual(4)
})
