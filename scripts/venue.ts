/**
 * A venue's own server, as on a small PC: a busy evening on it while it is connected, then a whole day sold with the
 * line to the cloud pulled out, and how long it takes until the cloud has everything afterwards.
 *
 *   pnpm build
 *   node scripts/venue.ts [--screens 30] [--minutes 5] [--day-orders 1500] [--day-minutes 25]
 *
 * Empties and uses the databases mubinflow_load_cloud and mubinflow_load_venue.
 */
import { type ChildProcess, execFileSync, spawn } from 'node:child_process'
import { rmSync } from 'node:fs'
import { cpus, totalmem } from 'node:os'
import { parseArgs } from 'node:util'
import { identityApi, syncApi } from '@mubinflow/contracts'
import { createDatabase } from '../apps/api/src/platform/db.ts'
import { createCable } from '../apps/api/test/cable.ts'
import { check, drain, type Finding } from './load/checks.ts'
import { type Promised, playEvening } from './load/evening.ts'
import { Caller, Stopwatch } from './load/http.ts'
import { watchMemory } from './load/measure.ts'
import { OWNER_PASSWORD, pairScreens, setUp } from './load/setup.ts'
import { loadEnv } from './load-env.ts'

loadEnv()

const { values } = parseArgs({
  options: {
    screens: { type: 'string', default: '30' },
    minutes: { type: 'string', default: '5' },
    'day-orders': { type: 'string', default: '1500' },
    'day-minutes': { type: 'string', default: '25' },
    port: { type: 'string', default: process.env.MF_LOAD_PORT ?? '4980' },
  },
})
const say = (text: string) => process.stdout.write(`${text}\n`)
const host = process.env.MF_TEST_PG_HOST ?? 'localhost:5432'
const ports = { cloud: Number(values.port), venue: Number(values.port) + 1 }

function server(kind: 'cloud' | 'venue') {
  const name = `mubinflow_load_${kind}`
  const urls = {
    MF_DATABASE_URL: `postgres://mubinflow_app:mubinflow_app@${host}/${name}`,
    MF_ADMIN_DATABASE_URL: `postgres://mubinflow:mubinflow@${host}/${name}`,
  }
  const env = {
    ...process.env,
    ...urls,
    MF_NODE_KIND: kind,
    MF_DATA_DIR: `.data/load-${kind}`,
    MF_PORT: String(ports[kind]),
    MF_PUBLIC_URL: `http://localhost:${ports[kind]}`,
    MF_WEB_DIR: 'apps/web/dist',
    MF_PROXIES: '1',
    MF_LOG_LEVEL: 'error',
  }
  rmSync(env.MF_DATA_DIR, { recursive: true, force: true })
  execFileSync('node', ['apps/api/src/cli.ts', 'reset'], { env, stdio: 'ignore' })
  let running: ChildProcess | undefined
  return {
    base: env.MF_PUBLIC_URL,
    databaseUrl: urls.MF_DATABASE_URL,
    dataDir: env.MF_DATA_DIR,
    admin: createDatabase(urls.MF_ADMIN_DATABASE_URL, 3),
    get pid() {
      return running?.pid as number
    },
    async start() {
      // With MF_TRACE set to a file, the venue's server writes where the time of its busy requests goes.
      const trace =
        env.MF_NODE_KIND === 'venue' && process.env.MF_TRACE ? ['--import', './scripts/load/trace.ts'] : []
      running = spawn('node', [...trace, 'apps/api/src/main.ts'], {
        env,
        stdio: ['ignore', 'inherit', 'inherit'],
      })
      await until(`the ${kind} server to start`, () =>
        fetch(`${env.MF_PUBLIC_URL}/api/health`).then(
          (r) => r.ok,
          () => false,
        ),
      )
    },
    async stop() {
      if (running) {
        const gone = new Promise((resolve) => running?.once('exit', resolve))
        running.kill()
        await gone
      }
      await this.admin.db.destroy()
    },
  }
}

async function until(what: string, ready: () => Promise<boolean>, seconds = 900): Promise<number> {
  const from = Date.now()
  while (!(await ready())) {
    if (Date.now() - from > seconds * 1_000) throw new Error(`Still waiting for ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return (Date.now() - from) / 1_000
}

/** The records a day of selling makes. The cloud must end up with each of them. */
const RECORDS = [
  'ordering.guest_order',
  'ordering.order_line',
  'ordering.guest_check',
  'ordering.ticket',
  'payments.payment',
  'tax.invoice',
  'tax.invoice_line',
  'ledger.entry',
  'ledger.line',
  'stock.movement',
  'platform.audit',
]
type Pool = ReturnType<typeof createDatabase>['pool']
async function counts(pool: Pool): Promise<Record<string, number>> {
  const out: Record<string, number> = {}
  for (const table of RECORDS) {
    out[table] = (await pool.query(`select count(*)::int as n from ${table}`)).rows[0].n as number
  }
  return out
}

const show = (title: string, watch: Stopwatch) => {
  say(`\n${title}\n   count    p50    p95    max  operation (ms)`)
  for (const row of watch.table()) {
    const n = (v: number, w = 6) => String(Math.round(v)).padStart(w)
    say(`${n(row.count, 8)} ${n(row.p50)} ${n(row.p95)} ${n(row.max)}  ${row.name}`)
  }
  for (const [key, n] of watch.refusals) say(`${String(n).padStart(6)} × refused: ${key}`)
}

say(`Machine: ${cpus().length} × ${cpus()[0]?.model}, ${Math.round(totalmem() / 2 ** 30)} GB`)
const cloud = server('cloud')
const venue = server('venue')
say('Setting up a company with one branch in the cloud')
const company = await setUp(
  cloud.databaseUrl,
  cloud.dataDir,
  { branches: 1, screens: Number(values.screens), tables: 80, guestTables: 40, pair: false },
  say,
)
const branch = company.branches[0]
if (!branch) throw new Error('No branch')

await cloud.start()
const cable = await createCable(ports.cloud)
await venue.start()
const findings: Finding[] = []
let failures: string[] = []
try {
  const quiet = new Stopwatch()
  const anonymous = (base: string) => new Caller(base, quiet, {})
  const owner = new Caller(cloud.base, quiet, { token: company.ownerToken, branchId: branch.id })
  const { code } = await owner.call(syncApi.connectVenue, {
    params: { branchId: branch.id },
    body: { name: 'Back office PC' },
  })
  const linked = Date.now()
  await anonymous(venue.base).call(syncApi.linkToCloud, { body: { cloudUrl: cable.url, code } })
  const link = () => anonymous(venue.base).call(syncApi.link)
  await until('the venue to go live', async () => (await link()).state === 'live')
  say(`The venue server has its copy of the company after ${((Date.now() - linked) / 1_000).toFixed(1)} s`)

  const signedIn = (await anonymous(venue.base).call(identityApi.login, {
    body: { email: company.email, password: OWNER_PASSWORD },
  })) as { token: string }
  const screens = await pairScreens(
    (who) => new Caller(venue.base, quiet, who),
    signedIn.token,
    branch.id,
    branch.staff,
  )
  const here = { ...company, ownerToken: signedIn.token, branches: [{ ...branch, screens }] }
  const step = async () => {
    const drained = await drain(venue.admin.pool)
    const seconds = await until('the venue to have sent everything', async () => {
      const state = await link()
      return state.online && state.unsent === 0
    })
    return { drained, seconds }
  }

  // 1. An evening, connected to the cloud.
  const evening = new Stopwatch()
  const memory = watchMemory([venue.pid], venue.admin.pool)
  say(`\nAn evening on the venue server: ${values.minutes} minutes, ${screens.length} screens`)
  const from = Date.now()
  const first = await playEvening(venue.base, evening, here, {
    seconds: Number(values.minutes) * 60,
    ratePerMinute: 8,
    phones: 0.4,
    eatSeconds: [30, 70],
  })
  const length = (Date.now() - from) / 1_000
  const after = await step()
  const used = await memory.stop()
  show(`Venue evening: ${first.partiesServed} parties, ${evening.requests} requests`, evening)
  say(
    `Venue server ${Math.round(used.serverMb)} MB at most, ${Math.round((used.serverCpuSeconds / length) * 100)}% of one processor. PostgreSQL (with the cloud's database too) ${Math.round(used.databaseMb)} MB, ${Math.round((used.databaseCpuSeconds / length) * 100)}%`,
  )
  say(`Announcements waiting at most ${used.waiting}, oldest ${used.oldestWaitingSeconds.toFixed(1)} s`)
  say(`Everything in the cloud ${after.seconds.toFixed(1)} s after the last announcement was handled`)

  // 2. A day with the line pulled out.
  cable.unplug()
  await until('the venue to notice', async () => !(await link()).online)
  const orders = Number(values['day-orders'])
  const minutes = Number(values['day-minutes'])
  say(`\nThe line is out. Selling about ${orders} orders in ${minutes} minutes`)
  const day = new Stopwatch()
  const before = await counts(venue.admin.pool)
  const dayMemory = watchMemory([venue.pid], venue.admin.pool)
  const dayFrom = Date.now()
  const second: Promised = await playEvening(venue.base, day, here, {
    seconds: minutes * 60,
    ratePerMinute: orders / minutes,
    phones: 0.25,
    // A quick kitchen, and everybody stays until the food is there.
    eatSeconds: [12, 18],
    kitchenSeconds: [
      [1, 2],
      [3, 6],
    ],
  })
  const dayLength = (Date.now() - dayFrom) / 1_000
  await drain(venue.admin.pool, 600)
  const dayUsed = await dayMemory.stop()
  show(`The day without a line: ${second.partiesServed} parties in ${Math.round(dayLength)} s`, day)
  say(
    `Venue server ${Math.round(dayUsed.serverMb)} MB at most. Announcements waiting at most ${dayUsed.waiting}, oldest ${dayUsed.oldestWaitingSeconds.toFixed(1)} s`,
  )
  const made = await counts(venue.admin.pool)
  const waiting = (await link()).unsent
  say(
    `${waiting} changes wait to be sent: ${RECORDS.map((t) => `${(made[t] ?? 0) - (before[t] ?? 0)} ${t}`).join(', ')}`,
  )

  cable.plugIn()
  const plugged = Date.now()
  await until(
    'the cloud to have everything',
    async () => {
      const state = await link()
      if (!state.online || state.unsent > 0) return false
      const there = await counts(cloud.admin.pool)
      return RECORDS.every((t) => (there[t] ?? 0) >= (made[t] ?? 0))
    },
    3_600,
  )
  say(`The line is back: the cloud had everything after ${((Date.now() - plugged) / 1_000).toFixed(1)} s`)
  // What arrived is announced in the cloud, which has its own work to do with it: books, reports, notes.
  const worked = await drain(cloud.admin.pool, 900)
  say(
    `and had worked through what arrived after another ${(worked.ms / 1_000).toFixed(1)} s (${worked.left} left)`,
  )

  const promised: Promised = {
    ...second,
    lines: new Map([...first.lines, ...second.lines]),
    paid: new Map([...first.paid, ...second.paid]),
    failures: [...first.failures, ...second.failures],
  }
  failures = promised.failures
  for (const [where, pool] of [
    ['Venue', venue.admin.pool],
    ['Cloud', cloud.admin.pool],
  ] as const) {
    const found = await check(pool, company.companyId, promised)
    findings.push(...found.map((f) => ({ ...f, what: `${where}: ${f.what}` })))
  }
  const there = await counts(cloud.admin.pool)
  const everywhere = await counts(venue.admin.pool)
  for (const table of RECORDS) {
    findings.push({
      what: `Both servers hold the same number of ${table}`,
      // The cloud also keeps what was done in the cloud itself, such as setting the company up.
      ok:
        table === 'platform.audit'
          ? (there[table] ?? 0) >= (everywhere[table] ?? 0)
          : there[table] === everywhere[table],
      detail: `venue ${everywhere[table]}, cloud ${there[table]}`,
    })
  }
  const conflicts = (await cloud.admin.pool.query('select count(*)::int as n from platform.sync_conflict'))
    .rows[0].n as number
  findings.push({
    what: 'No change lost to a conflict',
    ok: conflicts === 0,
    detail: `${conflicts} conflicts`,
  })
} finally {
  await venue.stop()
  await cable.close()
  await cloud.stop()
}
say('')
for (const f of findings) say(`${f.ok ? 'ok  ' : 'FAIL'} ${f.what} (${f.detail})`)
if (failures.length > 0) {
  say(`\n${failures.length} things went wrong, for example:`)
  for (const failure of [...new Set(failures)].slice(0, 10)) say(`  ${failure}`)
}
process.exit(findings.length > 0 && findings.every((f) => f.ok) && failures.length === 0 ? 0 : 1)
