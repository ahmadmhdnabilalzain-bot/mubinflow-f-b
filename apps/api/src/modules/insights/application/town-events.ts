import type { Ctx } from '../../../platform/context.ts'
import type { TownEvent } from '../domain/town.ts'

/** What is on in town for these branches: their own entries and those for every branch. */
export async function townFor(
  ctx: Ctx,
  branchIds: readonly string[],
): Promise<(TownEvent & { id: string; branchId: string | null })[]> {
  const rows = await ctx.tx
    .selectFrom('insights.townEvent')
    .select(['id', 'branchId', 'kind', 'title', 'fromDay', 'toDay'])
    .where('removed', '=', false)
    .orderBy('fromDay')
    .orderBy('id')
    .execute()
  return rows
    .filter((r) => !r.branchId || branchIds.includes(r.branchId))
    .map((r) => ({
      id: r.id,
      branchId: r.branchId,
      kind: r.kind,
      title: r.title,
      from: r.fromDay,
      to: r.toDay,
    }))
}
