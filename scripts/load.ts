/**
 * Plays a busy evening against the production build and says how fast everything was, what it cost and whether
 * anything was lost or done twice.
 *
 *   pnpm build
 *   node scripts/load.ts --branches 30 --screens 15 --minutes 5
 *
 * Options: --rate parties per branch and minute (5), --phones share ordering from their own phone (0.4),
 * --tables and --guest-tables per branch, --json file for the full numbers, --processes server processes side by side
 * as with deploy/Caddyfile.processes (1). --saved keeps the setup of the branches and starts the next run from it.
 * Empties and uses the database MF_LOAD_DB (mubinflow_load). Fails when anything was lost, doubled or refused.
 */
import { type ChildProcess, execFileSync, spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { cpus, totalmem } from 'node:os'
import { parseArgs } from 'node:util'
import { createDatabase } from '../apps/api/src/platform/db.ts'
import { check, drain } from './load/checks.ts'
import { playEvening } from './load/evening.ts'
import { front } from './load/front.ts'
import { Stopwatch } from './load/http.ts'
import { slowestQueries, watchMemory } from './load/measure.ts'
import { type Company, setUp } from './load/setup.ts'
import { loadEnv } from './load-env.ts'

loadEnv()

const { values } = parseArgs({
  options: {
    branches: { type: 'string', default: '30' },
    screens: { type: 'string', default: '15' },
    minutes: { type: 'string', default: '5' },
    rate: { type: 'string', default: '5' },
    phones: { type: 'string', default: '0.4' },
    tables: { type: 'string', default: '40' },
    'guest-tables': { type: 'string', default: '25' },
    port: { type: 'string', default: process.env.MF_LOAD_PORT ?? '4980' },
    processes: { type: 'string', default: '1' },
    /** Processors the server may use, as taskset names them, such as 0 or 0,1. Everything else shares the rest. */
    cpus: { type: 'string' },
    /** Keep the setup and use it again. Remove .data/load-kept-* after a change to the tables. */
    saved: { type: 'boolean', default: false },
    json: { type: 'string' },
    /** Folder for a processor profile of the server, to open in Chrome's developer tools. */
    profile: { type: 'string' },
  },
})

const say = (text: string) => process.stdout.write(`${text}\n`)
const host = process.env.MF_TEST_PG_HOST ?? 'localhost:5432'
const name = process.env.MF_LOAD_DB ?? 'mubinflow_load'
const databaseUrl = `postgres://mubinflow_app:mubinflow_app@${host}/${name}`
const adminUrl = `postgres://mubinflow:mubinflow@${host}/${name}`
const dataDir = '.data/load'
const base = `http://localhost:${values.port}`

say(`Machine: ${cpus().length} × ${cpus()[0]?.model}, ${Math.round(totalmem() / 2 ** 30)} GB`)
rmSync(dataDir, { recursive: true, force: true })

// A setup of many branches takes half an hour. With --saved it is kept, and put back in seconds the next time.
const shape = [values.branches, values.screens, values.tables, values['guest-tables']].join('_')
const kept = { database: `${name}_kept_${shape}`, dir: `.data/load-kept-${shape}` }
const server = createDatabase(`postgres://mubinflow:mubinflow@${host}/postgres`, 1)
const copy = async (from: string, to: string) => {
  await server.pool.query(`drop database if exists "${to}" with (force)`)
  await server.pool.query(`create database "${to}" template "${from}"`)
}
const restored = values.saved && existsSync(`${kept.dir}/company.json`)
if (restored) {
  await copy(kept.database, name)
  cpSync(`${kept.dir}/files`, dataDir, { recursive: true })
} else {
  execFileSync('node', ['apps/api/src/cli.ts', 'reset'], {
    env: { ...process.env, MF_DATABASE_URL: databaseUrl, MF_ADMIN_DATABASE_URL: adminUrl },
    stdio: 'ignore',
  })
}

const size = {
  branches: Number(values.branches),
  screens: Number(values.screens),
  tables: Number(values.tables),
  guestTables: Number(values['guest-tables']),
  pair: true,
}
let company: Company
if (restored) {
  say(`The saved setup of ${values.branches} branches with ${values.screens} screens each`)
  company = JSON.parse(readFileSync(`${kept.dir}/company.json`, 'utf8')) as Company
} else {
  say(`Setting up ${values.branches} branches with ${values.screens} screens each`)
  company = await setUp(databaseUrl, dataDir, size, say)
  if (values.saved) {
    await copy(name, kept.database)
    // A setup that uploaded nothing has no folder yet.
    mkdirSync(dataDir, { recursive: true })
    cpSync(dataDir, `${kept.dir}/files`, { recursive: true })
    writeFileSync(`${kept.dir}/company.json`, JSON.stringify(company))
  }
}
await server.db.destroy()
const { db, pool } = createDatabase(adminUrl, 4)
await pool.query('create extension if not exists pg_stat_statements').catch(() => undefined)

const ports = Array.from({ length: Number(values.processes) }, (_, i) => Number(values.port) + i)
const node = [
  ...(values.cpus ? ['taskset', '-c', values.cpus] : []),
  'node',
  ...(values.profile ? ['--cpu-prof', `--cpu-prof-dir=${values.profile}`] : []),
  'apps/api/src/main.ts',
]
const servers: ChildProcess[] = ports.map((port, i) =>
  spawn(node[0] as string, node.slice(1), {
    env: {
      ...process.env,
      MF_DATABASE_URL: databaseUrl,
      MF_DATA_DIR: dataDir,
      MF_PORT: String(port),
      MF_PUBLIC_URL: base,
      MF_PRIMARY_URL: i === 0 ? '' : base,
      MF_WEB_DIR: 'apps/web/dist',
      // One proxy in front, as in the cloud, so that each phone is counted by its own address.
      MF_PROXIES: '1',
      MF_LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'inherit', 'inherit'],
  }),
)
const address = front(ports.map((port) => `http://localhost:${port}`))
let exitCode = 1
try {
  for (const port of ports) {
    for (let i = 0; i < 100; i++) {
      const up = await fetch(`http://localhost:${port}/api/health`).then(
        (r) => r.ok,
        () => false,
      )
      if (up) break
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }
  await pool.query('select pg_stat_statements_reset()').catch(() => undefined)
  const watch = new Stopwatch()
  const memory = watchMemory(
    servers.map((server) => server.pid as number),
    pool,
  )
  const pace = {
    seconds: Number(values.minutes) * 60,
    ratePerMinute: Number(values.rate),
    phones: Number(values.phones),
    eatSeconds: [30, 70] as [number, number],
  }
  say(`The evening: ${values.minutes} minutes, ${values.rate} parties a minute in each branch`)
  const from = Date.now()
  const promised = await playEvening(address, watch, company, pace)
  const seconds = (Date.now() - from) / 1_000
  const drained = await drain(pool)
  const used = await memory.stop()
  const queries = await slowestQueries(pool)
  const findings = await check(pool, company.companyId, promised)

  const table = watch.table()
  say(
    `\n${watch.requests} requests in ${Math.round(seconds)} s (${Math.round(watch.requests / seconds)} a second), ${promised.liveMessages} live messages`,
  )
  say(`All screens opened at once and had their data after ${(promised.allOpenedMs / 1_000).toFixed(1)} s`)
  say(`${promised.partiesServed} parties served and paid, ${promised.sentTwice} things sent twice on purpose`)
  say('\nSlowest 5 percent per operation (ms)')
  say('   count    p50    p95    max  operation')
  for (const row of table) {
    const n = (v: number, w = 6) => String(Math.round(v)).padStart(w)
    say(`${n(row.count, 8)} ${n(row.p50)} ${n(row.p95)} ${n(row.max)}  ${row.name}`)
  }
  if (queries) {
    say(
      `\nDatabase: ${queries.total.calls} statements, ${Math.round(queries.total.ms / 1_000)} s of work. Most of it:`,
    )
    for (const q of queries.top)
      say(`${String(q.total_ms).padStart(8)} ms ${String(q.calls).padStart(8)} × ${q.mean_ms} ms  ${q.query}`)
  }
  say(
    `\nServer: ${Math.round(used.serverMb)} MB at most, ${Math.round((used.serverCpuSeconds / seconds) * 100)}% of one processor`,
  )
  say(
    `Database: ${Math.round(used.databaseMb)} MB at most, ${Math.round((used.databaseCpuSeconds / seconds) * 100)}% of one processor`,
  )
  say(
    `Announcements waiting at most: ${used.waiting}, oldest ${used.oldestWaitingSeconds.toFixed(1)} s. All handled ${(drained.ms / 1_000).toFixed(1)} s after the last party (${drained.left} left)`,
  )
  if (watch.refusals.size > 0) {
    say('\nRefused requests:')
    for (const [key, n] of watch.refusals) say(`${String(n).padStart(6)} × ${key}`)
  }
  if (promised.failures.length > 0) {
    say(`\n${promised.failures.length} things went wrong, for example:`)
    for (const failure of [...new Set(promised.failures)].slice(0, 10)) say(`  ${failure}`)
  }
  say('')
  for (const f of findings) say(`${f.ok ? 'ok  ' : 'FAIL'} ${f.what} (${f.detail})`)
  if (values.json) {
    writeFileSync(
      values.json,
      JSON.stringify(
        { seconds, table, queries, used, drained, findings, failures: promised.failures },
        null,
        2,
      ),
    )
  }
  exitCode = findings.every((f) => f.ok) && promised.failures.length === 0 ? 0 : 1
} finally {
  const gone = servers.map((server) => new Promise((resolve) => server.once('exit', resolve)))
  for (const server of servers) server.kill()
  await Promise.all(gone)
  await db.destroy()
}
process.exit(exitCode)
