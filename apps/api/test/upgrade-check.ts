/**
 * Upgrades a copy of a database made by an older version, and says what changed that should not have: every column an
 * old table had, in every old row, the owner's reports, and the shape of the database beside a new one.
 *
 *   node apps/api/test/upgrade-check.ts <folder of the old version> <its database>
 *
 * The folder is a checkout of that version, installed, whose .env names the database (with demo data: pnpm seed).
 */
import { execFileSync } from 'node:child_process'
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import pg from 'pg'
import { createDatabaseIfMissing, migrate } from '../src/platform/migrate.ts'
import { ADMIN_URL, APP_URL } from './connection.ts'
import { schemaShape, shapeDifference } from './schema-shape.ts'

const [folder, source] = process.argv.slice(2)
if (!folder || !source) throw new Error('Name the old folder and its database')
const repository = path.resolve(import.meta.dirname, '../../..')
const copy = `${source}_upgraded`
const say = (text: string) => process.stdout.write(`${text}\n`)
const out = (name: string) => path.join(tmpdir(), `${source}-${name}.json`)

async function on<T>(database: string, work: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: ADMIN_URL(database) })
  await client.connect()
  try {
    return await work(client)
  } finally {
    await client.end()
  }
}

/** Stamps of change, which a step that fills a new column moves. */
const STAMPS = ['updated_at', 'row_version', 'row_node']

type Columns = Map<string, string[]>
const columnsOf = (database: string): Promise<Columns> =>
  on(database, async (db) => {
    const { rows } = await db.query<{ name: string; columns: string[] }>(
      `select c.table_schema || '.' || c.table_name as name, array_agg(c.column_name::text order by c.column_name) as columns
         from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
        where t.table_type = 'BASE TABLE' and c.table_schema not in ('pg_catalog', 'information_schema')
        group by 1`,
    )
    return new Map(rows.map((r) => [r.name, r.columns.filter((x) => !STAMPS.includes(x))]))
  })

/** For each old table: how many rows, and one mark for all their old columns. */
const marksOf = (database: string, columns: Columns) =>
  on(database, async (db) => {
    const marks = new Map<string, { rows: number; mark: string }>()
    for (const [name, list] of columns) {
      const [schema, table] = name.split('.') as [string, string]
      const row = list.map((c) => `"${c}"`).join(', ')
      const { rows } = await db.query<{ rows: number; mark: string }>(
        `select count(*)::int as rows, coalesce(md5(string_agg(h, '' order by h)), '') as mark
           from (select md5(row(${row})::text) as h from "${schema}"."${table}") marked`,
      )
      marks.set(name, rows[0] as { rows: number; mark: string })
    }
    return marks
  })

const headline = (database: string) =>
  on(database, async (db) => {
    const { rows } = await db.query<Record<string, string>>(`select
      (select count(*) from tax.invoice)::text as invoices,
      (select sum(total_fils) from tax.invoice)::text as sales_fils,
      (select sum(vat_fils) from tax.invoice)::text as invoice_vat_fils,
      (select coalesce(sum(vat_fils), 0) from tax.credit_note)::text as credit_vat_fils,
      (select sum(amount_fils) from payments.payment)::text as payments_fils,
      (select sum(value_micro) from stock.movement)::text as stock_value_micro,
      (select sum(debit_fils) from ledger.line)::text as ledger_debit_fils,
      (select sum(credit_fils) from ledger.line)::text as ledger_credit_fils`)
    return rows[0] as Record<string, string>
  })

/** Everything the old answer held must be in the new one, unchanged. A new version may say more. */
function lost(before: unknown, after: unknown, at = ''): string[] {
  if (before === null || typeof before !== 'object') {
    return before === after ? [] : [`${at}: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`]
  }
  if (Array.isArray(before)) {
    const now = Array.isArray(after) ? after : []
    const own = before.length === now.length ? [] : [`${at}: ${before.length} entries -> ${now.length}`]
    return [...own, ...before.flatMap((item, i) => lost(item, now[i], `${at}[${i}]`))]
  }
  return Object.entries(before).flatMap(([key, value]) =>
    lost(value, (after as Record<string, unknown> | undefined)?.[key], `${at}.${key}`),
  )
}

const figures = (where: string, database: string, name: string, ...more: string[]) => {
  copyFileSync(
    path.join(repository, 'scripts/upgrade-figures.ts'),
    path.join(where, 'scripts/upgrade-figures.ts'),
  )
  const env = {
    ...process.env,
    MF_DATABASE_URL: APP_URL(database),
    MF_ADMIN_DATABASE_URL: ADMIN_URL(database),
  }
  const printed = execFileSync('node', ['scripts/upgrade-figures.ts', out(name), ...more], {
    cwd: where,
    env,
  })
  if (printed.length) say(printed.toString().trim())
  return JSON.parse(readFileSync(out(name), 'utf8')) as unknown
}

await on('postgres', async (db) => {
  await db.query(`drop database if exists ${copy} with (force)`)
  await db.query(`create database ${copy} template ${source}`)
})
const columns = await columnsOf(copy)
const reportsBefore = figures(folder, copy, 'before')
// Taken after the old reports, which may themselves have noted that somebody signed in.
const marksBefore = await marksOf(copy, columns)
const before = await headline(copy)

const from = Date.now()
const applied = await migrate(ADMIN_URL(copy), APP_URL(copy))
say(`${applied.length} steps in ${((Date.now() - from) / 1_000).toFixed(1)} s`)

const marksAfter = await marksOf(copy, columns)
const changed = [...columns.keys()].filter(
  (t) => JSON.stringify(marksBefore.get(t)) !== JSON.stringify(marksAfter.get(t)),
)
say(`Old tables: ${columns.size}. Changed by the upgrade itself:`)
for (const table of changed)
  say(`  ${table}: ${marksBefore.get(table)?.rows} rows -> ${marksAfter.get(table)?.rows}`)

const reports = figures(repository, copy, 'after')
const settled = figures(repository, copy, 'settled', '--settle')
const after = await headline(copy)

const fresh = `${source}_fresh`
await on('postgres', (db) => db.query(`drop database if exists ${fresh} with (force)`))
await createDatabaseIfMissing(ADMIN_URL(fresh))
await migrate(ADMIN_URL(fresh), APP_URL(fresh))
const shape = shapeDifference(await schemaShape(ADMIN_URL(copy)), await schemaShape(ADMIN_URL(fresh)))
await on('postgres', (db) => db.query(`drop database ${fresh} with (force)`))

say(`Figures before: ${JSON.stringify(before)}`)
say(`Figures after:  ${JSON.stringify(after)}`)
const problems = [
  ...(JSON.stringify(before) === JSON.stringify(after) ? [] : ['the headline figures differ']),
  ...lost(reportsBefore, reports).map((l) => `report, right after: ${l}`),
  ...lost(reportsBefore, settled).map((l) => `report, once settled: ${l}`),
  ...shape.onlyUpgraded.map((l) => `only in the upgraded database: ${l.slice(0, 200)}`),
  ...shape.onlyNew.map((l) => `only in a new database: ${l.slice(0, 200)}`),
]
writeFileSync(out('problems'), JSON.stringify(problems, null, 1))
for (const problem of problems.slice(0, 40)) say(`PROBLEM ${problem}`)
say(problems.length ? `FAILED: ${problems.length}` : 'PASSED')
process.exitCode = problems.length ? 1 : 0
