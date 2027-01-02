import { sql } from 'kysely'
import { companyKey } from '../../../platform/company-key.ts'
import type { Ctx } from '../../../platform/context.ts'
import { unseal } from '../../../platform/crypto.ts'
import { csv } from '../domain/csv.ts'

/**
 * Everything a company owns, as one spreadsheet file per kind of record. It goes through the register of tables, so a
 * new module's records are included the day its tables exist.
 */

/** The machinery of the product, not records of the company. */
const NOT_RECORDS = new Set([
  'platform.event',
  'platform.event_delivery',
  'platform.job_run',
  'platform.idempotency',
  // The key that seals the company's secrets.
  'platform.company_key',
  'platform.notification_read',
  'identity.approval',
  'operator.licence',
])
/** Keys and passwords open doors. They are not data, and a copy of them would be a risk. */
const CREDENTIALS =
  /password|pin_hash|totp|token|secret|pairing_code|public_key|signature|code_hash|link_key|link_hash|_sealed/
const SEALED = /^[A-Za-z0-9_-]{38,}$/

export interface Sheet {
  name: string
  text: string
}

export async function exportSheets(
  ctx: Ctx,
): Promise<{ sheets: Sheet[]; files: { id: string; name: string }[] }> {
  const key = await companyKey(ctx.tx, ctx.services, ctx.companyId)
  /** What was stored encrypted is the company's too, and is handed over readable. */
  const open = (value: unknown): unknown => {
    if (typeof value !== 'string' || !SEALED.test(value)) return value
    try {
      return unseal(value, key, ctx.companyId)
    } catch {
      return value
    }
  }
  const tables = await ctx.tx
    .selectFrom('platform.tableRegistry')
    .select('tableName')
    .orderBy('tableName')
    .execute()
  const sheets: Sheet[] = []
  for (const { tableName } of tables) {
    if (NOT_RECORDS.has(tableName)) continue
    // Row-level security keeps this to the company.
    const { rows } = await sql<{ row: Record<string, unknown> }>`
      select to_jsonb(t) as row from ${sql.table(tableName)} t order by t.id`.execute(ctx.tx)
    const first = rows[0]?.row
    if (!first) continue
    const columns = Object.keys(first).filter(
      (c) => !CREDENTIALS.test(c) && c !== 'row_version' && c !== 'row_node' && c !== 'company_id',
    )
    const opened = rows.map(({ row }) => Object.fromEntries(columns.map((c) => [c, open(row[c])])))
    sheets.push({ name: `${tableName.replace('.', '/')}.csv`, text: csv(columns, opened) })
  }
  const files = await ctx.tx
    .selectFrom('platform.file')
    .select(['id', 'name', 'mime'])
    .orderBy('id')
    .execute()
  await ctx.audit('operator.data_exported', { details: { sheets: sheets.length, files: files.length } })
  return {
    sheets,
    files: files.map((f) => ({
      id: f.id,
      name: `${f.id}${f.name ? `-${f.name.replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(-60)}` : `.${f.mime.split('/')[1]}`}`,
    })),
  }
}

export const README = `Everything this company kept in MubinFlow.

One spreadsheet per kind of record, in a folder per part of the product. Columns ending in _fils are money in fils:
divide by 100 for dirhams. Columns ending in _milli or called qty are thousandths. Times are in UTC.
Pictures and documents are in the folder "files"; their names begin with the id the records refer to.

Passwords, PINs and connection keys are left out on purpose.
`
