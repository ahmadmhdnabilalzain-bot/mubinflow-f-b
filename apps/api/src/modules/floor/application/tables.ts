import { type FloorPlanData, type FloorTable, type Noise, type PlanTable, Room } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'

function tableQuery(ctx: Ctx) {
  return ctx.tx
    .selectFrom('floor.diningTable as t')
    .innerJoin('floor.area as a', 'a.id', 't.areaId')
    .select([
      't.id',
      't.branchId',
      't.areaId',
      't.name',
      't.seats',
      't.minSeats',
      't.kind',
      't.combinesWith',
      't.features',
    ])
    .select(['a.name as areaName', 'a.nameAr as areaNameAr', 'a.smoking'])
    .where('t.branchId', '=', ctx.branch)
    .where('t.archivedAt', 'is', null)
    .orderBy('a.position')
    .orderBy((eb) => eb.fn<number>('length', ['t.name']))
    .orderBy('t.name')
}

/** Tables of the current branch that are in use, in the order of their area and name. */
export async function listTables(ctx: Ctx): Promise<FloorTable[]> {
  const rows = await tableQuery(ctx).execute()
  return rows.map((r) => ({
    ...r,
    kind: r.kind as FloorTable['kind'],
    features: r.features as FloorTable['features'],
  }))
}

export async function listPlanTables(ctx: Ctx): Promise<PlanTable[]> {
  const rows = await tableQuery(ctx)
    .select(['a.outdoor', 't.x', 't.y', 't.width', 't.height', 't.rotation', 't.shape'])
    .execute()
  return rows.map((r) => ({
    ...r,
    kind: r.kind as PlanTable['kind'],
    features: r.features as PlanTable['features'],
    shape: r.shape as PlanTable['shape'],
  }))
}

/** Areas and tables with their places, for screens that draw the floor. */
export async function getFloorPlan(ctx: Ctx): Promise<FloorPlanData> {
  const areas = await ctx.tx
    .selectFrom('floor.area')
    .select([
      'id',
      'name',
      'nameAr',
      'smoking',
      'outdoor',
      'licensed',
      'sunFrom',
      'sunTo',
      'noise',
      'position',
      'room',
      'roomVersion',
    ])
    .where('branchId', '=', ctx.branch)
    .where('archivedAt', 'is', null)
    .orderBy('position')
    .orderBy('id')
    .execute()
  return {
    areas: areas.map((a) => ({ ...a, noise: a.noise as Noise | null, room: Room.parse(a.room) })),
    tables: await listPlanTables(ctx),
  }
}

/** The names of those of these tables that the liquor licence does not cover. */
export async function tablesOutsideLicence(ctx: Ctx, tableIds: readonly string[]): Promise<string[]> {
  if (tableIds.length === 0) return []
  const rows = await ctx.tx
    .selectFrom('floor.diningTable as t')
    .innerJoin('floor.area as a', 'a.id', 't.areaId')
    .select('t.name')
    .where('t.id', 'in', [...tableIds])
    .where('a.licensed', '=', false)
    .execute()
  return rows.map((r) => r.name)
}
