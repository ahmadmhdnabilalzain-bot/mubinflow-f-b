import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import pg from 'pg'

const MIGRATIONS_DIR = path.resolve(import.meta.dirname, '../../migrations')

export interface Migration {
  name: string
  text: string
}

export function readMigrations(dir = MIGRATIONS_DIR): Migration[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((name) => ({ name, text: readFileSync(path.join(dir, name), 'utf8') }))
}

export function migrationsHash(): string {
  const hash = createHash('sha256')
  for (const m of readMigrations()) hash.update(m.name).update(m.text)
  return hash.digest('hex').slice(0, 16)
}

/** Creates the limited role the app runs as. The password comes from the app's own connection string. */
async function ensureAppRole(client: pg.Client, appUrl: string): Promise<void> {
  const password = decodeURIComponent(new URL(appUrl).password)
  const literal = client.escapeLiteral(password)
  await client.query('select pg_advisory_lock(727001)')
  try {
    const { rowCount } = await client.query("select 1 from pg_roles where rolname = 'mubinflow_app'")
    if (!rowCount) await client.query(`create role mubinflow_app login password ${literal}`)
  } finally {
    await client.query('select pg_advisory_unlock(727001)')
  }
}

export async function createDatabaseIfMissing(adminUrl: string): Promise<void> {
  const url = new URL(adminUrl)
  const name = url.pathname.slice(1)
  url.pathname = '/postgres'
  const client = new pg.Client({ connectionString: url.toString() })
  await client.connect()
  try {
    const { rowCount } = await client.query('select 1 from pg_database where datname = $1', [name])
    if (rowCount) return
    // Lists sort the way people read, in Arabic too, whatever language the computer itself is set to.
    const sorting = `template template0 locale_provider icu icu_locale 'en-US'`
    await client.query(`create database ${client.escapeIdentifier(name)} ${sorting}`)
  } finally {
    await client.end()
  }
}

/**
 * Applies every migration that has not run yet, each in its own transaction, also one numbered below what has run: a
 * later release fills gaps. upgrade.test.ts proves that the released versions end where a new installation does.
 */
export async function migrate(
  adminUrl: string,
  appUrl: string,
  migrations: Migration[] = readMigrations(),
): Promise<string[]> {
  const client = new pg.Client({ connectionString: adminUrl })
  await client.connect()
  const applied: string[] = []
  try {
    await ensureAppRole(client, appUrl)
    await client.query('select pg_advisory_lock(727002)')
    await client.query(
      'create table if not exists public.migration (name text primary key, checksum text not null, applied_at timestamptz not null default now())',
    )
    const { rows } = await client.query<{ name: string; checksum: string }>(
      'select name, checksum from public.migration',
    )
    const done = new Map(rows.map((r) => [r.name, r.checksum]))
    for (const { name, text } of migrations) {
      const checksum = createHash('sha256').update(text).digest('hex')
      const before = done.get(name)
      if (before) {
        if (before !== checksum)
          throw new Error(`Migration ${name} was changed after it was applied. Add a new one.`)
        continue
      }
      await client.query('begin')
      try {
        await client.query(text)
        await client.query('insert into public.migration (name, checksum) values ($1, $2)', [name, checksum])
        await client.query('commit')
      } catch (error) {
        await client.query('rollback')
        throw new Error(`Migration ${name} failed: ${(error as Error).message}`, { cause: error })
      }
      applied.push(name)
    }
  } finally {
    await client.end()
  }
  return applied
}
