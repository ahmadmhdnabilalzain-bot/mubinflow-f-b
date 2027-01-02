import type { SyncChange } from '@mubinflow/contracts'
import { type RawBuilder, sql } from 'kysely'
import type { Database, Tx } from '../../../platform/db.ts'
import type { SyncTables } from './tables.ts'

/**
 * How many rows travel at once. A page grows so that it never ends inside a transaction: an invoice arrives with its
 * lines or not at all. Only a job with more than `most` rows is cut, such as a large import.
 */
export const PAGE = { rows: 500, most: 2_000 }

/**
 * The last entry of a company's change log for which everything before it is there too. Waits for work that was writing
 * when it looked, usually a few milliseconds. Null when that takes too long: try again later.
 */
export async function settledThrough(db: Database, companyId: string): Promise<number | null> {
  const writers = () =>
    sql<{ writer: string }>`
      select pid || '/' || virtualtransaction as writer from pg_locks
      where locktype = 'advisory' and database = (select oid from pg_database where datname = current_database())
        and classid = 727010 and objid = (hashtext(${companyId})::bigint & 4294967295)::oid and objsubid = 2`
      .execute(db)
      .then(({ rows }) => new Set(rows.map((r) => r.writer)))
  const { rows } = await sql<{ seq: number | null }>`
    select pg_sequence_last_value(pg_get_serial_sequence('platform.change_log', 'seq')::regclass) as seq`.execute(
    db,
  )
  const before = await writers()
  for (let i = 0; before.size > 0; i++) {
    if (i >= 200) return null
    await new Promise((resolve) => setTimeout(resolve, 25))
    const now = await writers()
    for (const writer of before) if (!now.has(writer)) before.delete(writer)
  }
  return rows[0]?.seq ?? 0
}

interface Logged {
  seq: number
  /** The transaction that made it. */
  txid: string | null
  branchId: string | null
  tableName: string
  rowId: string
  op: SyncChange['op']
  rowVersion: number
  data: Record<string, unknown> | null
}

/** The changes meant for the other server after one place in the log and up to another. */
type Read = (after: number, through: RawBuilder<unknown>, limit: number) => Promise<Logged[]>

/**
 * The next page of changes another server needs, in the order they were written.
 * - to the cloud: everything made on this server.
 * - to a venue server: shared records and its own branch, without what it sent itself.
 */
export async function readChanges(
  tx: Tx,
  tables: SyncTables,
  range: { after: number; through: number },
  to: { kind: 'cloud'; ownNode: string } | { kind: 'venue'; node: string; branchId: string },
): Promise<{ changes: SyncChange[]; position: number; more: boolean }> {
  const read: Read = (after, through, limit) =>
    sql<Logged>`
      select seq, txid::text as txid, branch_id, table_name, row_id, op, row_version, data
      from platform.change_log
      where company_id = platform.company_id() and seq > ${after} and seq <= ${range.through} and seq <= ${through}
        and ${
          to.kind === 'cloud'
            ? sql`origin_node = ${to.ownNode}`
            : sql`origin_node <> ${to.node} and (branch_id is null or branch_id = ${to.branchId})`
        }
      order by seq limit ${limit}`
      .execute(tx)
      .then((found) => found.rows)
  const rows = await read(range.after, sql`${range.through}`, PAGE.rows)
  const more = rows.length === PAGE.rows
  if (more) rows.push(...(await restOfJobs(rows, read)))
  const wanted = to.kind === 'cloud' ? rows : await onlyFor(tx, tables, rows, to.branchId)
  return {
    changes: wanted.map((r) => ({
      table: r.tableName,
      id: r.rowId,
      op: r.op,
      version: r.rowVersion,
      node: typeof r.data?.row_node === 'string' ? r.data.row_node : null,
      data: r.data,
    })),
    position: more ? (rows.at(-1)?.seq ?? range.after) : Math.max(range.after, range.through),
    more,
  }
}

/**
 * What follows a page until no transaction is cut in two. Transactions overlap in the log, so finishing one can bring in
 * the start of another. Nothing when that leads too far: then the page ends where it is.
 */
async function restOfJobs(page: readonly Logged[], read: Read): Promise<Logged[]> {
  const jobs = new Set(page.flatMap((r) => r.txid ?? []))
  const rest: Logged[] = []
  if (jobs.size === 0) return rest
  for (;;) {
    const next = await read(
      (rest.at(-1) ?? page.at(-1))?.seq ?? 0,
      sql`(select max(seq) from platform.change_log
        where company_id = platform.company_id() and txid in (${sql.join([...jobs].map((id) => sql`${id}::xid8`))}))`,
      PAGE.most,
    )
    if (next.length === 0) return rest
    rest.push(...next)
    if (page.length + rest.length > PAGE.most) return []
    for (const { txid } of next) if (txid) jobs.add(txid)
  }
}

/** Leaves out rows of other branches that only their parent can tell apart, such as order lines. */
async function onlyFor(tx: Tx, tables: SyncTables, rows: Logged[], branchId: string): Promise<Logged[]> {
  const keep = new Map<Logged, boolean>()
  const unclear = new Map<string, Logged[]>()
  for (const row of rows) {
    const table = tables.get(row.tableName)
    if (!table) keep.set(row, false)
    else if (row.branchId === branchId || row.op === 'DELETE') keep.set(row, true)
    else if (tables.ownersOf(table).length === 0) keep.set(row, table.sync === 'both')
    else unclear.set(row.tableName, [...(unclear.get(row.tableName) ?? []), row])
  }
  for (const [name, group] of unclear) {
    const table = tables.get(name)
    if (!table) continue
    const { rows: found } = await sql<{ id: string }>`
      select t.id from ${sql.table(name)} as t
      where t.id in (${sql.join(group.map((g) => g.rowId))}) and ${tables.belongsTo(table, 't', branchId)}`.execute(
      tx,
    )
    const ids = new Set(found.map((f) => f.id))
    for (const row of group) keep.set(row, ids.has(row.rowId))
  }
  return rows.filter((row) => keep.get(row))
}

/**
 * One page of the first copy. The cursor is the table's place in the order and the last id sent.
 * writtenBy: also every row this server wrote, such as a log line of no particular branch. For sending records back.
 */
export async function copyRows(
  tx: Tx,
  tables: SyncTables,
  /** Null: everything the company has, for moving it to another server. */
  branchId: string | null,
  cursor: string | null,
  writtenBy: string | null = null,
): Promise<{ rows: SyncChange[]; next: string | null }> {
  const [place = '0', last = '00000000-0000-0000-0000-000000000000'] = cursor?.split('/') ?? []
  let index = Number(place)
  let after = last
  const rows: SyncChange[] = []
  while (index < tables.inOrder.length) {
    const table = tables.inOrder[index]
    if (!table) break
    const room = PAGE.rows - rows.length
    const page = (
      await sql<{ data: Record<string, unknown> }>`
        select to_jsonb(t) as data from ${sql.table(table.name)} as t
        where t.id > ${after} and (${branchId ? tables.belongsTo(table, 't', branchId) : sql.lit(true)}
          ${writtenBy ? sql`or t.row_node = ${writtenBy}` : sql``})
        order by t.id limit ${room}`.execute(tx)
    ).rows
    for (const { data } of page) {
      rows.push({
        table: table.name,
        id: data.id as string,
        op: 'INSERT',
        version: data.row_version as number,
        node: (data.row_node as string | null) ?? null,
        data,
      })
    }
    if (page.length === room) return { rows, next: `${index}/${rows.at(-1)?.id}` }
    index += 1
    after = '00000000-0000-0000-0000-000000000000'
  }
  return { rows, next: null }
}

/** Removes what every connected server has received. */
export async function trimChangeLog(tx: Tx, companyId: string): Promise<void> {
  const peers = await tx
    .selectFrom('platform.syncPeer')
    .select('ackedPosition')
    .where('companyId', '=', companyId)
    .where('revokedAt', 'is', null)
    .where('state', 'not in', ['waiting', 'replaced'])
    .execute()
  let query = tx.deleteFrom('platform.changeLog').where('companyId', '=', companyId)
  if (peers.length > 0) query = query.where('seq', '<=', Math.min(...peers.map((p) => p.ackedPosition ?? 0)))
  await query.execute()
}
