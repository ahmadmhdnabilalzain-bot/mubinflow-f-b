import { randomBytes } from 'node:crypto'
import {
  type AreaInput,
  type BodyOf,
  type floorApi,
  type Noise,
  type QuickSetupInput,
  Room,
  type TableInput,
} from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { defaultShape, nextNames, placeInRows } from '../domain/layout.ts'
import { getFloorPlan, listPlanTables } from './tables.ts'

/** Random and hard to guess, short enough to keep the printed code easy to scan. */
export const newTableCode = () => randomBytes(12).toString('base64url')

/** One person changes the floor of a branch at a time, so names and joins cannot cross. */
const lockFloor = (ctx: Ctx) => ctx.lock(`floor:${ctx.branch}`)
const changed = (ctx: Ctx, id?: string) => ctx.live('floor', { id })

async function usedNames(ctx: Ctx): Promise<string[]> {
  const rows = await ctx.tx
    .selectFrom('floor.diningTable')
    .select('name')
    .where('branchId', '=', ctx.branch)
    .where('archivedAt', 'is', null)
    .execute()
  return rows.map((r) => r.name)
}

async function areaOf(ctx: Ctx, id: string) {
  const area = await ctx.tx
    .selectFrom('floor.area')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .where('archivedAt', 'is', null)
    .executeTakeFirst()
  if (!area) throw notFound('Area')
  return area
}

async function addTables(
  ctx: Ctx,
  areaId: string,
  kind: QuickSetupInput['areas'][number]['kind'],
  seats: number,
  count: number,
): Promise<string[]> {
  const existing = await ctx.tx
    .selectFrom('floor.diningTable')
    .select(['y', 'height'])
    .where('areaId', '=', areaId)
    .where('archivedAt', 'is', null)
    .execute()
  const shape = defaultShape(kind, seats)
  const places = placeInRows(
    existing,
    Array.from({ length: count }, () => shape),
  )
  const names = nextNames(await usedNames(ctx), kind, count)
  const rows = names.map((name, i) => ({
    id: ctx.newId(),
    companyId: ctx.companyId,
    branchId: ctx.branch,
    areaId,
    name,
    seats,
    kind,
    qrToken: newTableCode(),
    rotation: 0,
    ...shape,
    ...(places[i] as { x: number; y: number }),
  }))
  await ctx.tx.insertInto('floor.diningTable').values(rows).execute()
  return rows.map((r) => r.id)
}

async function nextPosition(ctx: Ctx): Promise<number> {
  const row = await ctx.tx
    .selectFrom('floor.area')
    .select((eb) => eb.fn.max<number | null>('position').as('max'))
    .where('branchId', '=', ctx.branch)
    .executeTakeFirstOrThrow()
  return (row.max ?? -1) + 1
}

const alreadyMade = async (ctx: Ctx, sendingKey: string): Promise<boolean> =>
  (await ctx.tx
    .selectFrom('platform.audit')
    .select('id')
    .where('action', '=', 'floor.tables_created')
    .where('branchId', '=', ctx.branch)
    .where(sql<boolean>`details->>'sendingKey' = ${sendingKey}`)
    .limit(1)
    .executeTakeFirst()) !== undefined

export async function quickSetup(ctx: Ctx, input: QuickSetupInput) {
  await lockFloor(ctx)
  // Under the lock, so that of two taps sent together the second sees what the first did.
  if (input.sendingKey && (await alreadyMade(ctx, input.sendingKey))) return getFloorPlan(ctx)
  for (const wanted of input.areas) {
    // An area with the same name gets the new tables, so running the set-up twice does not make two halls.
    let area = await ctx.tx
      .selectFrom('floor.area')
      .select('id')
      .where('branchId', '=', ctx.branch)
      .where('archivedAt', 'is', null)
      .where('name', '=', wanted.name)
      .executeTakeFirst()
    if (!area) {
      area = await ctx.tx
        .insertInto('floor.area')
        .values({
          id: ctx.newId(),
          companyId: ctx.companyId,
          branchId: ctx.branch,
          name: wanted.name,
          nameAr: wanted.nameAr ?? null,
          smoking: wanted.smoking,
          outdoor: wanted.outdoor,
          licensed: wanted.licensed,
          sunFrom: wanted.sunFrom,
          sunTo: wanted.sunTo,
          noise: wanted.noise,
          position: await nextPosition(ctx),
        })
        .returning('id')
        .executeTakeFirstOrThrow()
    }
    await addTables(ctx, area.id, wanted.kind, wanted.seats, wanted.count)
  }
  await ctx.audit('floor.tables_created', {
    details: {
      tables: input.areas.reduce((sum, a) => sum + a.count, 0),
      ...(input.sendingKey ? { sendingKey: input.sendingKey } : {}),
    },
  })
  await changed(ctx)
  return getFloorPlan(ctx)
}

export async function saveArea(ctx: Ctx, id: string, input: AreaInput) {
  await lockFloor(ctx)
  const values = {
    name: input.name,
    nameAr: input.nameAr ?? null,
    smoking: input.smoking,
    outdoor: input.outdoor,
    licensed: input.licensed,
    sunFrom: input.sunFrom,
    sunTo: input.sunTo,
    noise: input.noise,
  }
  // Insert if new, then change: an id that belongs to another branch or company is reported as missing.
  await ctx.tx
    .insertInto('floor.area')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      position: await nextPosition(ctx),
      ...values,
    })
    .onConflict((c) => c.column('id').doNothing())
    .execute()
  const row = await ctx.tx
    .updateTable('floor.area')
    .set(values)
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .where('archivedAt', 'is', null)
    .returning([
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
    .executeTakeFirst()
  if (!row) throw notFound('Area')
  await ctx.audit('floor.area_saved', { entity: 'area', entityId: id, details: values })
  await changed(ctx, id)
  return { ...row, noise: row.noise as Noise | null, room: Room.parse(row.room) }
}

/**
 * The room is saved whole. A save made from an older copy is refused, so that the work of the person who saved first
 * is not lost without a word.
 */
export async function saveRoom(ctx: Ctx, id: string, input: BodyOf<typeof floorApi.saveRoom>) {
  await lockFloor(ctx)
  const area = await areaOf(ctx, id)
  if (area.roomVersion !== input.version) {
    throw conflict('room_changed', 'Somebody else changed this room. Reload the page')
  }
  const version = area.roomVersion + 1
  await ctx.tx
    .updateTable('floor.area')
    .set({ room: json(input.room), roomVersion: version })
    .where('id', '=', id)
    .execute()
  await ctx.audit('floor.room_saved', { entity: 'area', entityId: id, details: { name: area.name } })
  await changed(ctx, id)
  return { version }
}

export async function copyTable(ctx: Ctx, id: string) {
  await lockFloor(ctx)
  const from = await planTable(ctx, id)
  const [name] = nextNames(await usedNames(ctx), from.kind, 1)
  const made = ctx.newId()
  await ctx.tx
    .insertInto('floor.diningTable')
    .values({
      id: made,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      areaId: from.areaId,
      name: name as string,
      seats: from.seats,
      minSeats: from.minSeats,
      kind: from.kind,
      features: from.features,
      qrToken: newTableCode(),
      shape: from.shape,
      x: Math.min(5000, from.x + 50),
      y: Math.min(5000, from.y + 50),
      width: from.width,
      height: from.height,
      rotation: from.rotation,
    })
    .execute()
  await ctx.audit('floor.table_added', { entity: 'table', entityId: made })
  await changed(ctx, made)
  return planTable(ctx, made)
}

/** Takes tables out of use everywhere they are named. Rows stay, because old orders point to them. */
async function retire(ctx: Ctx, ids: string[]) {
  if (ids.length === 0) return
  await ctx.tx
    .updateTable('floor.diningTable')
    .set({ archivedAt: ctx.now.toISOString(), combinesWith: [] })
    .where('id', 'in', ids)
    .execute()
  const others = await ctx.tx
    .selectFrom('floor.diningTable')
    .select(['id', 'combinesWith'])
    .where('branchId', '=', ctx.branch)
    .where('archivedAt', 'is', null)
    .execute()
  for (const other of others) {
    const left = other.combinesWith.filter((id) => !ids.includes(id))
    if (left.length !== other.combinesWith.length) {
      await ctx.tx
        .updateTable('floor.diningTable')
        .set({ combinesWith: left })
        .where('id', '=', other.id)
        .execute()
    }
  }
}

export async function removeArea(ctx: Ctx, id: string) {
  await lockFloor(ctx)
  const area = await areaOf(ctx, id)
  const tables = await ctx.tx
    .selectFrom('floor.diningTable')
    .select('id')
    .where('areaId', '=', id)
    .where('archivedAt', 'is', null)
    .execute()
  await retire(
    ctx,
    tables.map((t) => t.id),
  )
  await ctx.tx
    .updateTable('floor.area')
    .set({ archivedAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .execute()
  await ctx.audit('floor.area_removed', { entity: 'area', entityId: id, details: { name: area.name } })
  await changed(ctx, id)
  return { ok: true as const }
}

async function planTable(ctx: Ctx, id: string) {
  const table = (await listPlanTables(ctx)).find((t) => t.id === id)
  if (!table) throw notFound('Table')
  return table
}

export async function addTable(ctx: Ctx, input: BodyOf<typeof floorApi.addTable>) {
  await lockFloor(ctx)
  await areaOf(ctx, input.areaId)
  const [id] = await addTables(ctx, input.areaId, input.kind, input.seats, 1)
  await ctx.audit('floor.table_added', { entity: 'table', entityId: id as string })
  await changed(ctx, id)
  return planTable(ctx, id as string)
}

export async function saveTable(ctx: Ctx, id: string, input: TableInput) {
  await lockFloor(ctx)
  const before = await planTable(ctx, id)
  await areaOf(ctx, input.areaId)
  const tables = await listPlanTables(ctx)
  if (tables.some((t) => t.id !== id && t.name === input.name)) {
    throw conflict('table_name_taken', 'Another table already has this name')
  }
  const joins = [...new Set(input.combinesWith)].filter((other) => other !== id)
  if (joins.some((other) => !tables.some((t) => t.id === other))) {
    throw invalid('unknown_table', 'A joined table does not exist in this branch')
  }
  await ctx.tx
    .updateTable('floor.diningTable')
    .set({ ...input, combinesWith: joins })
    .where('id', '=', id)
    .execute()
  // Joining works both ways, so the other table learns about it too.
  for (const other of tables) {
    if (other.id === id) continue
    const has = other.combinesWith.includes(id)
    const should = joins.includes(other.id)
    if (has === should) continue
    await ctx.tx
      .updateTable('floor.diningTable')
      .set({
        combinesWith: should ? [...other.combinesWith, id] : other.combinesWith.filter((x) => x !== id),
      })
      .where('id', '=', other.id)
      .execute()
  }
  await ctx.audit('floor.table_saved', {
    entity: 'table',
    entityId: id,
    details: { name: input.name, before: before.name },
  })
  await changed(ctx, id)
  return planTable(ctx, id)
}

export async function saveLayout(ctx: Ctx, input: BodyOf<typeof floorApi.saveLayout>) {
  for (const { id, ...place } of input.tables) {
    const row = await ctx.tx
      .updateTable('floor.diningTable')
      .set(place)
      .where('id', '=', id)
      .where('branchId', '=', ctx.branch)
      .where('archivedAt', 'is', null)
      .returning('id')
      .executeTakeFirst()
    if (!row) throw notFound('Table')
  }
  await changed(ctx)
  return { ok: true as const }
}

export async function removeTable(ctx: Ctx, id: string) {
  await lockFloor(ctx)
  const table = await planTable(ctx, id)
  await retire(ctx, [id])
  await ctx.audit('floor.table_removed', { entity: 'table', entityId: id, details: { name: table.name } })
  await changed(ctx, id)
  return { ok: true as const }
}
