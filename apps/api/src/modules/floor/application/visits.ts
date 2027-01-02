/**
 * When the guests' visits started from a table's cards were last ended. Kept as a setting of the branch, so that a
 * venue's own server refuses an old phone as the cloud does.
 */
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'

const KEY = 'floor.visits_ended'
/** By table id: the moment. */
const Ended = z.record(z.string(), z.string())

const read = (ctx: Ctx) => ctx.setting(KEY, Ended, {})

export const visitsEndedAt = async (ctx: Ctx, tableId: string): Promise<string | null> =>
  (await read(ctx))[tableId] ?? null

export async function endVisits(ctx: Ctx, tableId: string): Promise<void> {
  await ctx.lock(`${KEY}:${ctx.branch}`)
  await ctx.saveSetting(KEY, { ...(await read(ctx)), [tableId]: ctx.now.toISOString() }, ctx.branch)
}
