import { CamelCasePlugin, Kysely, PostgresDialect, type RawBuilder, sql, type Transaction } from 'kysely'
import pg from 'pg'
import type { DB } from './db-types.ts'
import { EmptyListsPlugin } from './empty-lists.ts'

// bigint holds fils, milli quantities and versions, all far below 2^53.
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => {
  const n = Number(v)
  if (!Number.isSafeInteger(n)) throw new RangeError(`Number too large: ${v}`)
  return n
})
// Dates stay text: 'YYYY-MM-DD' for days, ISO for moments.
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v)
pg.types.setTypeParser(pg.types.builtins.TIMESTAMPTZ, (v) => new Date(v).toISOString())

export type Database = Kysely<DB>
export type Tx = Transaction<DB>

export function createDatabase(url: string, max = 20): { db: Database; pool: pg.Pool } {
  // Waiting for ever would turn a shortage of connections into a server that never answers again.
  const pool = new pg.Pool({ connectionString: url, max, connectionTimeoutMillis: 10_000 })
  // A connection can be cut at any moment, when the database restarts or is restored. The pool throws it away and the
  // query on it fails. Without listeners the error would also stop the whole server.
  pool.on('connect', (client) =>
    client.on('error', (error) => process.stderr.write(`Database connection lost: ${error.message}\n`)),
  )
  pool.on('error', () => undefined)
  const db = new Kysely<DB>({
    dialect: new PostgresDialect({ pool }),
    plugins: [new CamelCasePlugin({ maintainNestedObjectKeys: true }), new EmptyListsPlugin()],
  })
  return { db, pool }
}

/** Runs work that can only see one company's rows. */
export function withCompany<T>(db: Database, companyId: string, work: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction().execute(async (tx) => {
    await sql`select set_config('app.company_id', ${companyId}, true)`.execute(tx)
    return work(tx)
  })
}

/** Runs work across companies: sign-in, background workers, the operator console. Use sparingly. */
export function withSystem<T>(db: Database, work: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction().execute(async (tx) => {
    await sql`select set_config('app.system', 'on', true)`.execute(tx)
    return work(tx)
  })
}

/** Writes a value into a jsonb column. Needed for arrays, which the driver would turn into SQL arrays. */
export function json(value: unknown): RawBuilder<string> {
  return sql<string>`${JSON.stringify(value ?? null)}::jsonb`
}
