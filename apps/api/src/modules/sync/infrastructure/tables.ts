import type { SyncChange } from '@mubinflow/contracts'
import { type RawBuilder, sql } from 'kysely'
import type { Tx } from '../../../platform/db.ts'

export interface SyncTable {
  name: string
  sync: 'up' | 'both'
  appendOnly: boolean
  hasBranch: boolean
  parents: { table: string; column: string }[]
}

/** Every table that travels, parents before the tables that refer to them. */
export class SyncTables {
  readonly inOrder: SyncTable[]
  readonly #byName: Map<string, SyncTable>

  constructor(tables: SyncTable[]) {
    this.#byName = new Map(tables.map((t) => [t.name, t]))
    this.inOrder = []
    const seen = new Set<string>()
    const visit = (table: SyncTable) => {
      if (seen.has(table.name)) return
      seen.add(table.name)
      for (const { table: name } of table.parents) {
        const parent = this.#byName.get(name)
        if (parent) visit(parent)
      }
      this.inOrder.push(table)
    }
    for (const table of tables) visit(table)
  }

  get(name: string): SyncTable | undefined {
    return this.#byName.get(name)
  }

  /** The parents that decide which branch a row belongs to, for tables without a branch of their own. */
  ownersOf(table: SyncTable): SyncTable['parents'] {
    if (table.hasBranch) return []
    return table.parents.filter(({ table: name }) => {
      const parent = this.#byName.get(name)
      return parent && parent !== table && (parent.hasBranch || this.ownersOf(parent).length > 0)
    })
  }

  /** SQL condition: this row belongs on the server of that branch. `row` is the table's alias. */
  belongsTo(table: SyncTable, row: string, branchId: string, depth = 0): RawBuilder<boolean> {
    const column = (name: string) => sql.ref(`${row}.${name}`)
    const shared = table.sync === 'both'
    if (table.hasBranch) {
      return shared
        ? sql<boolean>`(${column('branch_id')} = ${branchId} or ${column('branch_id')} is null)`
        : sql<boolean>`${column('branch_id')} = ${branchId}`
    }
    const owners = this.ownersOf(table)
    if (owners.length === 0) return sql<boolean>`${sql.lit(shared)}`
    const conditions = owners.map(({ table: name, column: key }) => {
      const parent = this.#byName.get(name) as SyncTable
      const alias = `p${depth}`
      return sql<boolean>`(${column(key)} is null or exists (select 1 from ${sql.table(name)} as ${sql.id(alias)}
        where ${sql.ref(`${alias}.id`)} = ${column(key)} and ${this.belongsTo(parent, alias, branchId, depth + 1)}))`
    })
    return sql<boolean>`(${sql.join(conditions, sql` and `)})`
  }
}

/** What decides about money, the licence or the servers themselves. Written in the cloud only, never taken from a venue. */
const CLOUD_WRITES = new Set([
  'payments.gateway',
  'payments.gateway_event',
  'payments.fee_rule',
  // What a branch may change is head office's to say.
  'catalog.branch_freedom',
  'payments.fee_claim',
  'operator.licence',
  // Who may owe how much is decided in the cloud; a venue's sales on account travel as their own records.
  'ledger.house_account',
  // Where a company's news is sent is decided in the cloud.
  'integrations.webhook',
  // Which companies sell and which branch is whose is decided in the cloud.
  'identity.legal_entity',
  'identity.branch_entity',
])
/** A venue may change these rows, but not create or remove them: which branches and companies exist is the cloud's. */
const CHANGE_ONLY = new Set(['identity.company', 'identity.branch'])
/**
 * Tables of the whole company that travel up and that a venue does write, by adding only. Every other table without a
 * branch, such as pay, bank accounts and payments to suppliers, is worked on in the cloud.
 */
const ADDED_FOR_COMPANY = new Set(['ledger.settlement', 'tax.cash_payment'])

export interface VenueWriter {
  branchId: string
  nodeId: string
  /** A server that was replaced may only add what it had not sent yet. */
  replaced: boolean
}

export interface SplitChanges {
  own: SyncChange[]
  /** Records of another branch. */
  foreign: SyncChange[]
  /** Records this server has no say in, whichever branch they belong to. */
  refused: SyncChange[]
}

/**
 * Rows a venue server may not write. It is a computer in a back office that can be stolen or tampered with, so the cloud
 * checks both what is sent and what is already stored: a change must not reach another branch's record by naming this
 * branch, by leaving the branch out, or by removing the record and sending a new one.
 */
export async function splitWrites(
  tx: Tx,
  tables: SyncTables,
  changes: readonly SyncChange[],
  venue: VenueWriter,
): Promise<SplitChanges> {
  const foreign = new Set<SyncChange>()
  const refused = new Set<SyncChange>()
  for (const [name, group] of Map.groupBy(changes, (c) => c.table)) {
    const table = tables.get(name)
    if (!table) continue // The database skips what it does not know.
    const owners = tables.ownersOf(table)
    const ofCompany = table.sync === 'up' && !table.hasBranch && owners.length === 0
    const ids = [...new Set(group.map((c) => c.id))]
    const { rows } = await sql<{ id: string }>`
      select t.id from ${sql.table(name)} as t where t.id in (${sql.join(ids)})`.execute(tx)
    const stored = new Set(rows.map((r) => r.id))

    for (const change of group) {
      const exists = stored.has(change.id)
      const removes = change.op === 'DELETE'
      if (
        CLOUD_WRITES.has(name) ||
        (CHANGE_ONLY.has(name) && (removes || !exists)) ||
        // A removed file could come back without its protection.
        (name === 'platform.file' && removes) ||
        (ofCompany && (!ADDED_FOR_COMPANY.has(name) || exists || removes)) ||
        (venue.replaced && (removes || (table.sync === 'both' && exists)))
      ) {
        refused.add(change)
        continue
      }
      // identity.*: people of other branches are managed with the company's other shared records.
      const branch = change.data?.branch_id
      if (!name.startsWith('identity.') && branch && branch !== venue.branchId) foreign.add(change)
    }
    // The stored record decides too, whatever the change says about itself.
    if (!name.startsWith('identity.') && stored.size > 0 && (table.hasBranch || owners.length > 0)) {
      const theirs = await sql<{ id: string }>`
        select t.id from ${sql.table(name)} as t
        where t.id in (${sql.join([...stored])})
          and not coalesce(${tables.belongsTo(table, 't', venue.branchId)}, false)
          and t.row_node is distinct from ${venue.nodeId}`.execute(tx)
      const others = new Set(theirs.rows.map((r) => r.id))
      for (const change of group) if (others.has(change.id)) foreign.add(change)
    }
    // Details such as invoice lines: the record they belong to decides.
    if (table.sync !== 'up') continue
    for (const { table: parentName, column } of owners) {
      const parent = tables.get(parentName)
      const parents = [...new Set(group.flatMap((c) => (c.data?.[column] ? [String(c.data[column])] : [])))]
      if (!parent || parents.length === 0) continue
      const others = await sql<{ id: string }>`
        select t.id from ${sql.table(parentName)} as t
        where t.id in (${sql.join(parents)}) and not ${tables.belongsTo(parent, 't', venue.branchId)}`.execute(
        tx,
      )
      const ids = new Set(others.rows.map((r) => r.id))
      for (const change of group) if (ids.has(String(change.data?.[column]))) foreign.add(change)
    }
  }
  // A supplier's credit is set against a bill: only against one of this branch.
  const settlements = changes.filter((c) => c.table === 'ledger.settlement' && !refused.has(c))
  if (settlements.length > 0) {
    const bills = settlements.map((c) => String(c.data?.bill_id))
    const { rows } = await sql<{ id: string }>`
      select id from ledger.bill where id in (${sql.join(bills)}) and branch_id is distinct from ${venue.branchId}`.execute(
      tx,
    )
    const others = new Set(rows.map((r) => r.id))
    for (const change of settlements) if (others.has(String(change.data?.bill_id))) foreign.add(change)
  }
  for (const change of refused) foreign.delete(change)
  return {
    own: changes.filter((c) => !foreign.has(c) && !refused.has(c)),
    foreign: [...foreign],
    refused: [...refused],
  }
}

/** Read once: the tables only change when the server is updated. */
export async function loadSyncTables(tx: Tx): Promise<SyncTables> {
  const tables = await tx
    .selectFrom('platform.syncTable')
    .select(['tableName', 'sync', 'appendOnly', 'hasBranch'])
    .where('sync', '<>', 'none')
    .orderBy('tableName')
    .execute()
  const references = await tx.selectFrom('platform.syncReference').selectAll().execute()
  return new SyncTables(
    tables.map((t) => ({
      name: t.tableName ?? '',
      sync: t.sync as SyncTable['sync'],
      appendOnly: t.appendOnly ?? false,
      hasBranch: t.hasBranch ?? false,
      parents: references
        .filter((r) => r.tableName === t.tableName && r.parentTable !== t.tableName)
        .map((r) => ({ table: r.parentTable ?? '', column: r.columnName ?? '' })),
    })),
  )
}
