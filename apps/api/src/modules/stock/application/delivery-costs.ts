/**
 * The newest delivery price of each ingredient across the company, for goods that arrived and have no bill yet. A
 * branch with its own server sees only its own deliveries, so the cloud tells it.
 */
import { type UnitCostMicro, unitCostFrom } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { runsCompanyWork } from '../../../platform/responsibility.ts'

export interface DeliveryCost {
  ingredientId: string
  unitCost: UnitCostMicro
  at: string
  movementId: string
}

const newer = (a: DeliveryCost, b: DeliveryCost) =>
  Date.parse(a.at) - Date.parse(b.at) || a.movementId.localeCompare(b.movementId)

/** The last delivery of each ingredient this server holds, looked up ingredient by ingredient through the index. */
export async function deliveredHere(ctx: Ctx, ids?: readonly string[]): Promise<DeliveryCost[]> {
  let query = ctx.tx
    .selectFrom('stock.ingredient as i')
    .innerJoinLateral(
      (eb) =>
        eb
          .selectFrom('stock.movement as m')
          .select(['m.id', 'm.qty', 'm.valueMicro', 'm.at'])
          .whereRef('m.ingredientId', '=', 'i.id')
          .where('m.kind', '=', 'receipt')
          .where('m.valueMicro', '>', 0)
          .orderBy('m.at', 'desc')
          .orderBy('m.id', 'desc')
          .limit(1)
          .as('last'),
      (join) => join.onTrue(),
    )
    .select(['i.id as ingredientId', 'last.id as movementId', 'last.qty', 'last.valueMicro', 'last.at'])
  if (ids) query = query.where('i.id', 'in', [...ids])
  return (await query.execute()).map((d) => ({
    ingredientId: d.ingredientId,
    unitCost: unitCostFrom(Math.round(d.valueMicro / 10_000), d.qty),
    at: d.at,
    movementId: d.movementId,
  }))
}

/** Writes down what this server knows, for those that cannot see it. An older delivery never replaces a newer one. */
export async function shareDeliveryCosts(ctx: Ctx, ids?: readonly string[]): Promise<void> {
  if (ids?.length === 0 || !(await runsCompanyWork(ctx))) return
  for (const cost of await deliveredHere(ctx, ids)) {
    await ctx.tx
      .insertInto('stock.deliveryCost')
      .values({
        id: sql<string>`platform.stable_id('stock.delivery_cost', ${ctx.companyId}::text, ${cost.ingredientId}::text)`,
        companyId: ctx.companyId,
        ingredientId: cost.ingredientId,
        unitCostMicro: cost.unitCost as number,
        deliveredAt: cost.at,
        movementId: cost.movementId,
      })
      .onConflict((c) =>
        c
          .column('ingredientId')
          .doUpdateSet({
            unitCostMicro: cost.unitCost as number,
            deliveredAt: cost.at,
            movementId: cost.movementId,
          })
          // The same again is no change, and nothing travels for it.
          .where((eb) =>
            eb.or([
              eb('stock.deliveryCost.deliveredAt', '<', cost.at),
              eb.and([
                eb('stock.deliveryCost.deliveredAt', '=', cost.at),
                eb('stock.deliveryCost.movementId', '<', cost.movementId),
              ]),
            ]),
          ),
      )
      .execute()
  }
}

/** For each ingredient the newer of what was delivered here and what was told. */
export async function newestDeliveryCosts(ctx: Ctx): Promise<Map<string, UnitCostMicro>> {
  const told = await ctx.tx
    .selectFrom('stock.deliveryCost')
    .select(['ingredientId', 'unitCostMicro', 'deliveredAt', 'movementId'])
    .execute()
  const newest = new Map<string, DeliveryCost>(
    told.map((t) => [
      t.ingredientId,
      {
        ingredientId: t.ingredientId,
        unitCost: t.unitCostMicro as UnitCostMicro,
        at: t.deliveredAt,
        movementId: t.movementId,
      },
    ]),
  )
  for (const here of await deliveredHere(ctx)) {
    const other = newest.get(here.ingredientId)
    if (!other || newer(here, other) >= 0) newest.set(here.ingredientId, here)
  }
  return new Map([...newest].map(([id, n]) => [id, n.unitCost]))
}
