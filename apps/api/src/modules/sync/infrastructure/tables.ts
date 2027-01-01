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

/**
 * Rows a venue server may not write: records of another branch in tables that only travel up, such as its invoices.
 * Shared records are not affected, and neither are company-wide ones without a branch.
 */
export async function splitOtherBranches(
  tx: Tx,
  tables: SyncTables,
  changes: readonly SyncChange[],
  branchId: string,
): Promise<{ own: SyncChange[]; foreign: SyncChange[] }> {
  const foreign = new Set<SyncChange>()
  for (const [name, group] of Map.groupBy(changes, (c) => c.table)) {
    const table = tables.get(name)
    if (table?.sync !== 'up') continue
    for (const change of group) {
      const branch = change.data?.branch_id
      if (branch && branch !== branchId) foreign.add(change)
    }
    // Details such as invoice lines: the record they belong to decides.
    for (const { table: parentName, column } of tables.ownersOf(table)) {
      const parent = tables.get(parentName)
      const ids = [...new Set(group.flatMap((c) => (c.data?.[column] ? [String(c.data[column])] : [])))]
      if (!parent || ids.length === 0) continue
      const { rows } = await sql<{ id: string }>`
        select t.id from ${sql.table(parentName)} as t
        where t.id in (${sql.join(ids)}) and not ${tables.belongsTo(parent, 't', branchId)}`.execute(tx)
      const others = new Set(rows.map((r) => r.id))
      for (const change of group) if (others.has(String(change.data?.[column]))) foreign.add(change)
    }
  }
  return { own: changes.filter((c) => !foreign.has(c)), foreign: [...foreign] }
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
