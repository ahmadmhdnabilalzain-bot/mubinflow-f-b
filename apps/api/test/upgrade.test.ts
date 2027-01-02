import { readFileSync } from 'node:fs'
import path from 'node:path'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createDatabaseIfMissing, migrate, readMigrations } from '../src/platform/migrate.ts'
import { ADMIN_URL, APP_URL } from './connection.ts'
import { schemaShape, shapeDifference } from './schema-shape.ts'

/**
 * A released installation must end where a new one does. Released migrations are never edited, so its database is
 * today's files cut down to the names that release had (releases/*.txt). Then the rest run, many of them numbered
 * below what is already there.
 */
const RELEASES = ['round-4-1fc896ac', 'main-5945cd80', 'round-5-c024ce17']
const names = (release: string) =>
  readFileSync(path.join(import.meta.dirname, 'releases', `${release}.txt`), 'utf8')
    .split('\n')
    .filter(Boolean)

const made: string[] = []
const database = async (label: string) => {
  const name = `mubinflow_upgrade_${label.replace(/\W/g, '_')}_${process.pid}`
  made.push(name)
  await createDatabaseIfMissing(ADMIN_URL(name))
  return name
}

let fresh: string[]
beforeAll(async () => {
  const name = await database('new')
  await migrate(ADMIN_URL(name), APP_URL(name))
  fresh = await schemaShape(ADMIN_URL(name))
}, 120_000)

afterAll(async () => {
  const client = new pg.Client({ connectionString: ADMIN_URL('postgres') })
  await client.connect()
  for (const name of made) await client.query(`drop database if exists ${name} with (force)`)
  await client.end()
})

describe('upgrading a released installation', () => {
  it.each(RELEASES)(
    'from %s takes every later migration and ends where a new installation does',
    async (release) => {
      const all = readMigrations()
      const had = new Set(names(release))
      // A name that is gone would mean a released migration was renamed: the installation would run it twice.
      expect([...had].filter((name) => !all.some((m) => m.name === name))).toEqual([])
      const name = await database(release)
      await migrate(
        ADMIN_URL(name),
        APP_URL(name),
        all.filter((m) => had.has(m.name)),
      )
      const applied = await migrate(ADMIN_URL(name), APP_URL(name))
      expect(applied).toHaveLength(all.length - had.size)
      expect(shapeDifference(await schemaShape(ADMIN_URL(name)), fresh)).toEqual({
        onlyUpgraded: [],
        onlyNew: [],
      })
    },
    240_000,
  )

  it('from round-5 takes numbers that come in between, and finishes after being stopped halfway', async () => {
    const all = readMigrations()
    const had = new Set(names('round-5-c024ce17'))
    const last = [...had].sort().at(-1) as string
    const between = all.filter((m) => !had.has(m.name) && m.name < last)
    expect(between.length).toBeGreaterThan(20)
    const name = await database('stopped')
    await migrate(
      ADMIN_URL(name),
      APP_URL(name),
      all.filter((m) => had.has(m.name)),
    )
    // Cut off in the middle, as by a power cut: one fails inside its transaction, and nothing of it stays.
    const pending = all.filter((m) => !had.has(m.name))
    const middle = pending[Math.floor(pending.length / 2)] as { name: string; text: string }
    const cut = all.map((m) => (m.name === middle.name ? { ...m, text: `${m.text}\n;select 1 / 0;` } : m))
    await expect(migrate(ADMIN_URL(name), APP_URL(name), cut)).rejects.toThrow(middle.name)
    await migrate(ADMIN_URL(name), APP_URL(name))
    expect(shapeDifference(await schemaShape(ADMIN_URL(name)), fresh)).toEqual({
      onlyUpgraded: [],
      onlyNew: [],
    })
  }, 240_000)
})
