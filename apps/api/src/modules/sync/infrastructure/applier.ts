import type { EVENTS, SyncChange } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { json, type Tx } from '../../../platform/db.ts'

type Outcome = 'applied' | 'same' | 'kept' | 'skipped'
export interface Peer {
  id: string
  nodeId: string
}

interface Options {
  /** Our own changes after this log entry are unknown to the other side. */
  unsentAfter?: number | null
  copying?: boolean
}

async function applyAll(tx: Tx, changes: SyncChange[], options: Options): Promise<Outcome[]> {
  const { rows } = await sql<{ outcome: Outcome }>`
    select platform.apply_change(
      c.value ->> 'table', c.value ->> 'op', (c.value ->> 'id')::uuid, (c.value ->> 'version')::bigint,
      (c.value ->> 'node')::uuid, nullif(c.value -> 'data', 'null'::jsonb), ${options.unsentAfter ?? null}::bigint, ${options.copying ?? false}
    ) as outcome
    from (select value from jsonb_array_elements(${json(changes)}) with ordinality order by ordinality) c`.execute(
    tx,
  )
  return rows.map((r) => r.outcome)
}

/** Runs work that may fail without losing the transaction around it. */
async function attempt<T>(tx: Tx, work: () => Promise<T>): Promise<{ value: T } | { error: string }> {
  await sql`savepoint attempt`.execute(tx)
  try {
    const value = await work()
    await sql`release savepoint attempt`.execute(tx)
    return { value }
  } catch (error) {
    await sql`rollback to savepoint attempt`.execute(tx)
    return { error: (error as Error).message }
  }
}

/**
 * Stores the other server's changes. Everything happens in the caller's transaction, together with noting how far we are.
 * A change that cannot be stored yet waits and is tried again after the next ones, so one bad row never stops the rest.
 */
export async function applyChanges(
  ctx: Ctx,
  peer: Peer,
  incoming: readonly SyncChange[],
  options: Options = {},
): Promise<{ applied: SyncChange[]; waiting: number }> {
  const { tx } = ctx
  const own = incoming.filter((c) => !c.data || c.data.company_id === ctx.companyId || c.id === ctx.companyId)
  const waiting = await tx
    .selectFrom('platform.syncWaiting')
    .select(['id', 'change'])
    .where('peerId', '=', peer.id)
    .orderBy('attempts')
    .orderBy('id')
    .limit(200)
    .execute()
  if (own.length === 0 && waiting.length === 0) return { applied: [], waiting: 0 }

  await sql`select set_config('app.sync_apply', 'on', true), set_config('app.sync_origin', ${peer.nodeId}, true)`.execute(
    tx,
  )
  const applied: SyncChange[] = []
  const note = (changes: SyncChange[], outcomes: Outcome[]) =>
    applied.push(...changes.filter((_, i) => outcomes[i] === 'applied'))

  const all = await attempt(tx, () => applyAll(tx, own, options))
  let left: { change: SyncChange; error: string; waitingId: number | null }[] = waiting.map((w) => ({
    change: w.change as unknown as SyncChange,
    error: '',
    waitingId: w.id,
  }))
  if ('value' in all) note(own, all.value)
  else left = [...own.map((change) => ({ change, error: all.error, waitingId: null })), ...left]

  // One by one, again and again while it helps: a row may wait for another one further down.
  const settled: number[] = []
  let progress = left.length > 0
  while (progress) {
    progress = false
    const still: typeof left = []
    for (const item of left) {
      const result = await attempt(tx, () => applyAll(tx, [item.change], options))
      if ('error' in result) still.push({ ...item, error: result.error })
      else {
        progress = true
        note([item.change], result.value)
        if (item.waitingId !== null) settled.push(item.waitingId)
      }
    }
    left = still
  }
  await sql`select set_config('app.sync_apply', '', true), set_config('app.sync_origin', '', true)`.execute(
    tx,
  )

  if (settled.length > 0) await tx.deleteFrom('platform.syncWaiting').where('id', 'in', settled).execute()
  const fresh = left.filter((l) => l.waitingId === null)
  if (fresh.length > 0) {
    await tx
      .insertInto('platform.syncWaiting')
      .values(
        fresh.map(({ change, error }) => ({
          companyId: ctx.companyId,
          peerId: peer.id,
          tableName: change.table,
          rowId: change.id,
          change: json(change),
          error,
        })),
      )
      .execute()
  }
  const old = left.flatMap((l) => (l.waitingId === null ? [] : [l.waitingId]))
  if (old.length > 0) {
    await tx
      .updateTable('platform.syncWaiting')
      .set({ attempts: sql`attempts + 1` })
      .where('id', 'in', old)
      .execute()
  }
  await announce(ctx, applied)
  return { applied, waiting: left.length }
}

/** Lets modules work out their figures again for rows that arrived. */
async function announce(ctx: Ctx, applied: SyncChange[]): Promise<void> {
  const name = 'sync.rows_arrived' satisfies keyof typeof EVENTS
  for (const [table, changes] of Map.groupBy(applied, (c) => c.table)) {
    if (ctx.services.handlersFor(name, table).length === 0) continue
    await ctx.emit(name, { table, ids: [...new Set(changes.map((c) => c.id))] })
  }
}
