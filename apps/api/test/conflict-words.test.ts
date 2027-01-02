/**
 * An owner must be able to read what clashed. Every shared table that can hold two versions of a record, every field of
 * it that is shown and every fixed word such a field can hold has words in English and in Arabic.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { isHidden, neededFor } from '../src/modules/sync/domain/shown.ts'
import { withSystem } from '../src/platform/db.ts'
import { createTestApp, type TestApp } from './harness.ts'

let t: TestApp
let columns: { table: string; column: string }[]
let fixed: { table: string; column: string; check: string }[]

beforeAll(async () => {
  t = await createTestApp()
  await withSystem(t.app.services.db, async (tx) => {
    columns = (
      await sql<{ table: string; column: string }>`
        select r.table_name as "table", c.column_name as "column"
        from platform.table_registry r
        join information_schema.columns c on c.table_schema || '.' || c.table_name = r.table_name
        where r.sync = 'both' and not r.append_only`.execute(tx)
    ).rows
    fixed = (
      await sql<{ table: string; column: string; check: string }>`
        select r.table_name as "table", a.attname as "column", pg_get_constraintdef(k.oid) as "check"
        from pg_constraint k
        join pg_class c on c.oid = k.conrelid
        join pg_namespace n on n.oid = c.relnamespace
        join platform.table_registry r on r.table_name = n.nspname || '.' || c.relname
        join pg_attribute a on a.attrelid = c.oid and a.attnum = any(k.conkey)
        where k.contype = 'c' and array_length(k.conkey, 1) = 1 and r.sync = 'both' and not r.append_only
          and pg_get_constraintdef(k.oid) like '%ARRAY%'`.execute(tx)
    ).rows
  })
})
afterAll(() => t.close())

const words = (lang: 'en' | 'ar'): Record<string, string> =>
  JSON.parse(
    readFileSync(
      path.resolve(import.meta.dirname, `../../web/src/shared/i18n/locales/sync/${lang}.json`),
      'utf8',
    ),
  )

describe.each(['en', 'ar'] as const)('the words of a clash in %s', (lang) => {
  const said = words(lang)

  it('names every shared table', () => {
    const missing = [...new Set(columns.map((c) => c.table))].filter((table) => !said[`table.${table}`])
    expect(missing).toEqual([])
  })

  it('names every field that is shown', () => {
    const missing = columns
      .filter((c) => !isHidden(c.table, c.column) && !said[`field.${c.column}`])
      .map((c) => `${c.table}.${c.column}`)
    expect(missing).toEqual([])
  })

  it('says every fixed word a shown field can hold', () => {
    const missing = fixed
      .filter((f) => !isHidden(f.table, f.column))
      .flatMap((f) => [...f.check.matchAll(/'([^']*)'::text/g)].map((m) => `value.${f.column}.${m[1]}`))
      .filter((key) => !said[key])
    expect(missing).toEqual([])
  })
})

it('keeps secrets and sealed fields out, and lets none of them be set by hand', () => {
  const secret = columns.filter((c) => /sealed|secret|password|pin_hash|totp|token|code_hash/.test(c.column))
  expect(secret.length).toBeGreaterThan(10)
  for (const c of secret) {
    expect([c.column, isHidden(c.table, c.column), neededFor(c.table, c.column)]).toEqual([
      c.column,
      true,
      null,
    ])
  }
})
