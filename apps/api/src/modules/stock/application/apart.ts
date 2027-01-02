import type { Ctx } from '../../../platform/context.ts'
import { conflict } from '../../../platform/errors.ts'
import { type Keeps, roomProblem, type Stored } from '../domain/apart.ts'

const WHY = {
  pork_apart: 'Pork is kept in a store room of its own',
  alcohol_apart: 'Alcohol is kept in its own store room',
} as const

export async function roomsOf(ctx: Ctx): Promise<{ id: string; keeps: Keeps }[]> {
  const rows = await ctx.tx
    .selectFrom('stock.place')
    .select(['id', 'keeps'])
    .where('branchId', '=', ctx.branch)
    .orderBy('position')
    .orderBy('createdAt')
    .execute()
  return rows.map((r) => ({ id: r.id, keeps: r.keeps as Keeps }))
}

const storedOf = async (ctx: Ctx, ids: readonly string[]) =>
  ids.length === 0
    ? []
    : ctx.tx
        .selectFrom('stock.ingredient')
        .select(['id', 'containsPork', 'category'])
        .where('id', 'in', [...ids])
        .execute()

const alcoholRoom = (rooms: readonly { keeps: Keeps }[]) => rooms.some((r) => r.keeps === 'alcohol')

/** The room something goes into when nobody chose one: the usual one if it may be there, else one where it may. */
export function rightRoom(
  rooms: readonly { id: string; keeps: Keeps }[],
  item: Stored,
  wanted: string,
): string {
  const fits = (r: { keeps: Keeps }) => roomProblem(item, r.keeps, alcoholRoom(rooms)) === null
  const usual = rooms.find((r) => r.id === wanted)
  // With nowhere right to go it still goes somewhere: a delivery that arrived must be counted.
  return usual && fits(usual) ? wanted : (rooms.find(fits)?.id ?? wanted)
}

/** Somebody chose this room for this ingredient. */
export async function assertRoom(ctx: Ctx, ingredientId: string, placeId: string): Promise<void> {
  const [item] = await storedOf(ctx, [ingredientId])
  const rooms = await roomsOf(ctx)
  const room = rooms.find((r) => r.id === placeId)
  if (!item || !room) return
  const problem = roomProblem(item, room.keeps, alcoholRoom(rooms))
  if (problem) throw conflict(problem, WHY[problem])
}

/** Goods are about to come in: pork is not taken before there is somewhere to keep it apart. */
export async function assertStorable(ctx: Ctx, ingredientIds: readonly string[]): Promise<void> {
  const pork = (await storedOf(ctx, ingredientIds)).some((i) => i.containsPork)
  if (pork && !(await roomsOf(ctx)).some((r) => r.keeps === 'pork')) {
    throw conflict('pork_needs_store', 'Mark a store room for pork before taking it in')
  }
}

/** A room is marked only when what is in it may be there. */
export async function assertMayMark(ctx: Ctx, placeId: string, keeps: Keeps): Promise<void> {
  if (keeps === 'any') return
  const inside = await ctx.tx
    .selectFrom('stock.level')
    .select('ingredientId')
    .where('branchId', '=', ctx.branch)
    .where('placeId', '=', placeId)
    .where('qty', '>', 0)
    .distinct()
    .execute()
  const items = await storedOf(
    ctx,
    inside.map((r) => r.ingredientId),
  )
  if (items.some((item) => roomProblem(item, keeps, true) !== null)) {
    throw conflict('room_holds_other', 'Move what may not stay out of this room first')
  }
}
