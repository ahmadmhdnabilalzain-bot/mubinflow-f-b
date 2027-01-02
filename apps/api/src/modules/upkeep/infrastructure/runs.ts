import type { RunKind, StatusLine } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import type { RunsByKind } from '../domain/checks.ts'

/** Keeps lines of the status files. Reading the same file again changes nothing. */
export async function storeRuns(
  ctx: Ctx,
  lines: readonly StatusLine[],
  branchId: string | null,
): Promise<void> {
  if (lines.length === 0) return
  await ctx.tx
    .insertInto('upkeep.run')
    .values(
      lines.map((line) => ({
        id: sql<string>`platform.stable_id(${ctx.companyId}::text, ${line.id}::text)`,
        companyId: ctx.companyId,
        branchId,
        kind: line.kind,
        ok: line.ok,
        at: line.at,
        detail: line.detail,
        sizeBytes: line.size,
      })),
    )
    .onConflict((c) => c.doNothing())
    .execute()
}

/** The newest attempt and the newest success of each kind, for one server. */
export async function latestRuns(ctx: Ctx, branchId: string | null): Promise<RunsByKind> {
  const rows = await ctx.tx
    .selectFrom('upkeep.run')
    .select(['kind', 'ok', 'at', 'detail', 'sizeBytes'])
    .distinctOn(['kind', 'ok'])
    .where('branchId', 'is not distinct from', branchId)
    .orderBy('kind')
    .orderBy('ok')
    .orderBy('at', 'desc')
    .execute()
  const runs: RunsByKind = {}
  for (const row of rows) {
    const kind = row.kind as RunKind
    const known = runs[kind] ?? { last: null, lastOkAt: null }
    if (!known.last || row.at > known.last.at)
      known.last = { ok: row.ok, at: row.at, detail: row.detail, sizeBytes: row.sizeBytes }
    if (row.ok) known.lastOkAt = row.at
    runs[kind] = known
  }
  return runs
}
