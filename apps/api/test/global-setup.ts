import { execFileSync } from 'node:child_process'
import path from 'node:path'
import pg from 'pg'
import { createDatabaseIfMissing, migrate, migrationsHash } from '../src/platform/migrate.ts'
import { ADMIN_URL, APP_URL } from './connection.ts'

/** Prepares one migrated template database. Each test file then gets its own copy in milliseconds. */
export default async function setup(project: { provide(key: 'templateDb', value: string): void }) {
  if (!process.env.CI) {
    execFileSync('bash', [path.resolve(import.meta.dirname, '../../../scripts/db-start.sh')], {
      stdio: 'ignore',
    })
  }
  const template = `mf_template_sorted_${migrationsHash()}`
  const lock = new pg.Client({ connectionString: ADMIN_URL('postgres') })
  await lock.connect()
  await lock.query('select pg_advisory_lock(727003)')
  try {
    await createDatabaseIfMissing(ADMIN_URL(template))
    await migrate(ADMIN_URL(template), APP_URL(template))
  } finally {
    await lock.end()
  }
  project.provide('templateDb', template)
}
