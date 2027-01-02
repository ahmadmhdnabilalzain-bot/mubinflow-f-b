import { AsyncLocalStorage } from 'node:async_hooks'
import { CamelCasePlugin, Kysely, PostgresDialect, type RawBuilder, sql, type Transaction } from 'kysely'
import pg from 'pg'
import type { DB } from './db-types.ts'
import { EmptyListsPlugin } from './empty-lists.ts'
import { remembering } from './remember.ts'
import { isoMoment } from './timestamp.ts'

// bigint holds fils, milli quantities and versions, all far below 2^53.
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => {
  const n = Number(v)
  if (!Number.isSafeInteger(n)) throw new RangeError(`Number too large: ${v}`)
  return n
})
// Dates stay text: 'YYYY-MM-DD' for days, ISO for moments.
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v)
pg.types.setTypeParser(pg.types.builtins.TIMESTAMPTZ, isoMoment)

export type Database = Kysely<DB>
export type Tx = Transaction<DB>

export function createDatabase(
  url: string,
  max = 20,
  options: { prepare?: boolean } = {},
): { db: Database; pool: pg.Pool } {
  // Waiting for ever would turn a shortage of connections into a server that never answers again.
  const pool = new pg.Pool({ connectionString: url, max, connectionTimeoutMillis: 10_000 })
  // A connection can be cut at any moment, when the database restarts or is restored. The pool throws it away and the
  // query on it fails. Without listeners the error would also stop the whole server.
  pool.on('connect', (client) => {
    client.on('error', (error) => process.stderr.write(`Database connection lost: ${error.message}\n`))
    if (options.prepare) prepareOnce(client)
  })
  pool.on('error', () => undefined)
  const db = new Kysely<DB>({
    dialect: new PostgresDialect({ pool }),
    plugins: [new CamelCasePlugin({ maintainNestedObjectKeys: true }), new EmptyListsPlugin()],
  })
  return { db, pool }
}

/** A statement with more values than this is usually a list of varying length, which would be a new one each time. */
const PREPARED_VALUES = 24
const PREPARED_STATEMENTS = 600
const statementNames = new Map<string, string>()

/** The same name for the same text, or none once there are too many to keep. */
function statementName(text: string): string | undefined {
  let name = statementNames.get(text)
  if (!name && statementNames.size < PREPARED_STATEMENTS) {
    name = `mf_${statementNames.size}`
    statementNames.set(text, name)
  }
  return name
}

/**
 * Lets PostgreSQL parse and plan a statement once per connection instead of every time. Only for work that runs the
 * same few statements very often on a database nobody else is changing, such as making the demo.
 */
function prepareOnce(client: pg.PoolClient): void {
  const query = client.query.bind(client) as (...args: unknown[]) => unknown
  client.query = ((text: unknown, values: unknown, ...rest: unknown[]) => {
    if (
      typeof text === 'string' &&
      Array.isArray(values) &&
      values.length > 0 &&
      values.length <= PREPARED_VALUES
    ) {
      const name = statementName(text)
      if (name) return query({ name, text, values }, ...rest)
    }
    return query(text, values, ...rest)
  }) as typeof client.query
}

interface Held {
  db: Database
  /** False once it is over: work it started may still be running, and holds nothing. */
  open: boolean
  outer: Held | undefined
}
const held = new AsyncLocalStorage<Held>()
let watching = false
/** Tests switch this on: work that holds a connection and asks the same pool for another then fails at once. */
export const refuseSecondConnections = (): void => {
  watching = true
}

/**
 * One connection for the whole of `work`. Whoever holds one must not ask the same pool for a second: as many of them at
 * once as there are connections would all wait for each other. Pass the transaction on, or use `services.side`.
 */
function inTransaction<T>(db: Database, work: (tx: Tx) => Promise<T>): Promise<T> {
  const run = (tx: Tx) => work(remembering(tx))
  if (!watching) return db.transaction().execute(run)
  const outer = held.getStore()
  for (let h = outer; h; h = h.outer) {
    if (h.open && h.db === db) {
      throw new Error('A second database connection was asked for while holding one (see platform/db.ts)')
    }
  }
  const mine: Held = { db, open: true, outer }
  return held.run(mine, () =>
    db
      .transaction()
      .execute(run)
      .finally(() => {
        mine.open = false
      }),
  )
}

/** Runs work that can only see one company's rows. */
export function withCompany<T>(db: Database, companyId: string, work: (tx: Tx) => Promise<T>): Promise<T> {
  return inTransaction(db, async (tx) => {
    await sql`select set_config('app.company_id', ${companyId}, true)`.execute(tx)
    return work(tx)
  })
}

/** Runs work across companies: sign-in, background workers, the operator console. Use sparingly. */
export function withSystem<T>(db: Database, work: (tx: Tx) => Promise<T>): Promise<T> {
  return inTransaction(db, async (tx) => {
    await sql`select set_config('app.system', 'on', true)`.execute(tx)
    return work(tx)
  })
}

/** Writes a value into a jsonb column. Needed for arrays, which the driver would turn into SQL arrays. */
export function json(value: unknown): RawBuilder<string> {
  return sql<string>`${JSON.stringify(value ?? null)}::jsonb`
}
