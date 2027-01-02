import type { SyncChange } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import type { Tx } from '../../../platform/db.ts'
import { applyChanges } from '../infrastructure/applier.ts'
import { copyRows } from '../infrastructure/change-log.ts'
import { loadSyncTables } from '../infrastructure/tables.ts'

/**
 * Moving a venue that ran on its own into a cloud: the same rows a first copy carries, all of them, and in the other
 * direction. Totals are worked out again where they arrive, by the same triggers and handlers as on a venue server.
 */
export async function* readCompany(tx: Tx): AsyncGenerator<SyncChange[]> {
  const tables = await loadSyncTables(tx)
  let cursor: string | null = null
  do {
    const page: Awaited<ReturnType<typeof copyRows>> = await copyRows(tx, tables, null, cursor)
    if (page.rows.length) yield page.rows
    cursor = page.next
  } while (cursor)
}

/** Stores them for a company that is not here yet. One row that cannot be stored stops the whole move. */
export async function writeCompany(
  ctx: Ctx,
  sourceNodeId: string,
  pages: AsyncIterable<SyncChange[]>,
): Promise<number> {
  const source = { id: ctx.newId(), nodeId: sourceNodeId }
  let rows = 0
  let waiting = 0
  for await (const page of pages) {
    ;({ waiting } = await applyChanges(ctx, source, page, { copying: true }))
    rows += page.length
  }
  // Rows that waited for one further on are tried again until nothing changes.
  for (let before = Number.POSITIVE_INFINITY; waiting > 0 && waiting < before; ) {
    before = waiting
    ;({ waiting } = await applyChanges(ctx, source, [], { copying: true }))
  }
  if (waiting > 0) {
    const stuck = await ctx.tx
      .selectFrom('platform.syncWaiting')
      .select(['tableName', 'error'])
      .where('peerId', '=', source.id)
      .limit(3)
      .execute()
    const why = stuck.map((s) => `${s.tableName}: ${s.error}`).join('; ')
    throw new Error(`Nothing was moved. ${waiting} records could not be stored (${why})`)
  }
  return rows
}
