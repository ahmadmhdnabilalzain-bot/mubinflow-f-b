/**
 * Calls every read of the contract as the owner, against a database with years behind it, and times each on the
 * server. Lists that go over the limit are reported and fail the run.
 *
 *   node scripts/history.ts --from mubinflow_demo --to mubinflow_history
 *   node scripts/slow.ts [--db mubinflow_history] [--limit 300] [--only /ledger] [--queries]
 *
 * --queries names the statements each slow operation spent its time on (needs pg_stat_statements).
 */
import { parseArgs } from 'node:util'
import * as contracts from '@mubinflow/contracts'
import { identityApi } from '@mubinflow/contracts'
import { buildApp } from '../apps/api/src/app.ts'
import { DEMO_LOGIN } from '../apps/api/src/demo/venue.ts'
import { loadConfig } from '../apps/api/src/platform/config.ts'
import { createDatabase } from '../apps/api/src/platform/db.ts'
import { Client } from '../apps/api/src/platform/local-client.ts'

const { values } = parseArgs({
  options: {
    db: { type: 'string', default: 'mubinflow_history' },
    limit: { type: 'string', default: '300' },
    only: { type: 'string' },
    queries: { type: 'boolean', default: false },
  },
})
const limit = Number(values.limit)
const host = process.env.MF_TEST_PG_HOST ?? 'localhost:5432'
const say = (text: string) => process.stdout.write(`${text}\n`)

const app = await buildApp(
  loadConfig({
    ...process.env,
    NODE_ENV: 'test',
    MF_DATABASE_URL: `postgres://mubinflow_app:mubinflow_app@${host}/${values.db}`,
    MF_LOG_LEVEL: 'error',
  }),
)
await app.http.ready()
const admin = createDatabase(`postgres://mubinflow:mubinflow@${host}/${values.db}`, 1)
const one = async (text: string) => (await admin.pool.query(text)).rows[0]?.v as string | undefined

const { token } = (await new Client(app).call(identityApi.login, { body: DEMO_LOGIN })) as { token: string }
const me = await new Client(app, { token }).call(identityApi.me)
const branchId = me.branches[0]?.id as string
const owner = new Client(app, { token, branchId })

const today = (await one(`select max(business_day)::text as v from tax.invoice`)) as string
const daysAgo = (n: number) => new Date(Date.parse(today) - n * 86_400_000).toISOString().slice(0, 10)
const month = today.slice(0, 7)

/** Which record fills an :id, by the start of the path. The newest, which is what people open. */
const RECORDS: [string, string][] = [
  ['/identity/', 'identity.app_user'],
  ['/catalog/items', 'catalog.item'],
  ['/catalog/menus', 'catalog.menu'],
  ['/ordering/orders', 'ordering.guest_order'],
  ['/ordering/history', 'ordering.guest_order'],
  ['/ordering/checks', 'ordering.guest_check'],
  ['/payments/checks', 'ordering.guest_check'],
  ['/payments/shifts', 'payments.shift'],
  ['/payments/receipts', 'payments.receipt'],
  ['/payments/invoices', 'tax.invoice'],
  ['/tax/invoices', 'tax.invoice'],
  ['/tax/credit-notes', 'tax.credit_note'],
  ['/guests/', 'guests.guest'],
  ['/reservations/', 'reservations.reservation'],
  ['/stock/ingredients', 'stock.ingredient'],
  ['/stock/counts', 'stock.count'],
  ['/stock/batches', 'stock.batch'],
  ['/purchasing/suppliers', 'purchasing.supplier'],
  ['/purchasing/orders', 'purchasing.order'],
  ['/purchasing/receipts', 'purchasing.receipt'],
  ['/purchasing/bills', 'purchasing.bill'],
  ['/ledger/entries', 'ledger.entry'],
  ['/ledger/accounts', 'ledger.account'],
  ['/people/staff', 'people.staff'],
  ['/people/payroll', 'people.payroll'],
  ['/compliance/items', 'compliance.item'],
  ['/compliance/batches', 'compliance.batch'],
  ['/inbox/threads', 'inbox.thread'],
  ['/floor/tables', 'floor.dining_table'],
]

interface Read {
  path: string
  query?: unknown
}
const reads: Read[] = []
for (const api of Object.values(contracts)) {
  if (typeof api !== 'object' || api === null) continue
  for (const endpoint of Object.values(api)) {
    const e = endpoint as {
      method?: string
      path?: string
      access?: string
      query?: { safeParse(v: unknown): { success: boolean } }
    }
    if (e.method !== 'GET' || !e.path) continue
    if (['public', 'guest', 'device', 'operator'].includes(e.access ?? '')) continue
    reads.push(e as Read)
  }
}

const twoGuests = (await admin.pool.query(`select id from guests.guest order by id desc limit 2`)).rows
const mergeOfTwo = { fromId: twoGuests[0]?.id as string, intoId: twoGuests[1]?.id as string }

/** Queries a screen would send: the last month, or the whole first year where a person may ask for one. */
const queries = (): Record<string, string>[] => [
  {},
  { from: daysAgo(30), to: today },
  { from: daysAgo(365), to: today },
  { month },
  { day: today },
  { date: today },
  { week: today },
  { lastDay: today },
  { days: '14' },
  { partySize: '2' },
  { method: 'card', until: today },
  { channel: 'waiter' },
  { from: daysAgo(30), to: today, format: 'csv' },
  { from: daysAgo(30), to: today, format: 'general' },
  { year: today.slice(0, 4) },
  { date: today, partySize: '2' },
  mergeOfTwo,
  { day: today, shift: 'evening' },
]

interface Result {
  name: string
  ms: number
  items: number | null
  kb: number
  note: string
}
const results: Result[] = []
const size = (value: unknown): number | null => {
  if (Array.isArray(value)) return value.length
  if (value && typeof value === 'object') {
    const lists = Object.values(value).filter(Array.isArray)
    return lists.length ? Math.max(...lists.map((l) => l.length)) : null
  }
  return null
}

for (const endpoint of reads.toSorted((a, b) => a.path.localeCompare(b.path))) {
  if (values.only && !endpoint.path.startsWith(values.only)) continue
  const params: Record<string, string> = {}
  let missing = false
  for (const [, name = ''] of endpoint.path.matchAll(/:(\w+)/g)) {
    const table = RECORDS.find(([start]) => endpoint.path.startsWith(start))?.[1]
    const value =
      name === 'day'
        ? today
        : name === 'month'
          ? month
          : name === 'staffId'
            ? await one(`select id as v from people.staff order by id desc limit 1`)
            : table
              ? await one(`select id as v from ${table} order by id desc limit 1`)
              : undefined
    if (value) params[name] = value
    else missing = true
  }
  if (missing) {
    results.push({ name: endpoint.path, ms: 0, items: null, kb: 0, note: 'no record to open' })
    continue
  }
  // The first set of values the contract takes, preferring the widest span of time it allows.
  const schema = (endpoint as { query?: { safeParse(v: unknown): { success: boolean } } }).query
  const taken = schema ? queries().filter((q) => schema.safeParse(q).success) : [{}]
  const widest =
    taken.filter((q) => 'from' in q).at(-1) ?? taken.find((q) => Object.keys(q).length) ?? taken[0]
  const tries = [...new Map([taken[0], widest].map((q) => [JSON.stringify(q), q])).values()]
  for (const query of tries) {
    const name = `${endpoint.path}${query && Object.keys(query).length ? `?${new URLSearchParams(query)}` : ''}`
    if (values.queries) await admin.pool.query('select pg_stat_statements_reset()')
    const times: number[] = []
    let body: unknown
    let note = ''
    for (let i = 0; i < 3 && !note; i++) {
      const from = performance.now()
      try {
        body = await owner.call(endpoint as never, { params, query: query as never })
      } catch (error) {
        note = (error as Error).message.slice(0, 90)
      }
      times.push(performance.now() - from)
    }
    const ms = Math.round(times.toSorted((a, b) => a - b)[Math.floor(times.length / 2)] ?? 0)
    results.push({
      name,
      ms,
      items: size(body),
      kb: Math.round(JSON.stringify(body ?? null).length / 1024),
      note,
    })
    if (values.queries && ms > limit) {
      const { rows } = await admin.pool.query(
        `select calls::int, round(total_exec_time / 3)::int as ms, regexp_replace(left(query, 900), '\\s+', ' ', 'g') as query
         from pg_stat_statements where dbid = (select oid from pg_database where datname = current_database())
         order by total_exec_time desc limit 4`,
      )
      say(`\n## ${name}: ${ms} ms`)
      for (const row of rows) say(`  ${row.ms} ms, ${Math.round(row.calls / 3)} × ${row.query}`)
    }
  }
}

say('\n    ms   items     kB  read')
for (const r of results.toSorted((a, b) => b.ms - a.ms)) {
  say(
    `${String(r.ms).padStart(6)} ${String(r.items ?? '').padStart(7)} ${String(r.kb).padStart(6)}  ${r.name}${r.note ? `  (${r.note})` : ''}`,
  )
}
const slow = results.filter((r) => r.ms > limit)
say(`\n${results.length} reads, ${slow.length} over ${limit} ms`)
await app.close()
await admin.db.destroy()
process.exit(slow.length ? 1 : 0)
