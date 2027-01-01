import type { FloorTable } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'

/** Tables of the current branch that are in use, in the order of their area and name. */
export async function listTables(ctx: Ctx): Promise<FloorTable[]> {
  const rows = await ctx.tx
    .selectFrom('floor.diningTable as t')
    .innerJoin('floor.area as a', 'a.id', 't.areaId')
    .select(['t.id', 't.branchId', 't.areaId', 't.name', 't.seats', 't.minSeats', 't.kind', 't.combinesWith'])
    .select(['a.name as areaName', 'a.nameAr as areaNameAr', 'a.smoking'])
    .where('t.branchId', '=', ctx.branch)
    .where('t.archivedAt', 'is', null)
    .orderBy('a.position')
    .orderBy('t.name')
    .execute()
  return rows.map((r) => ({ ...r, kind: r.kind as FloorTable['kind'] }))
}
