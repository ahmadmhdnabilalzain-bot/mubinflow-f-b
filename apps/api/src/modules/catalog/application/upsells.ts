import type { Upsell, UpsellInput } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { lockMenus, menuChanged } from './shared.ts'

const itemsByIds = (ctx: Ctx, ids: readonly string[]) =>
  ids.length
    ? ctx.tx.selectFrom('catalog.item').select(['id', 'name', 'nameAr']).where('id', 'in', ids).execute()
    : Promise.resolve([])

const sectionsByIds = (ctx: Ctx, ids: readonly string[]) =>
  ids.length
    ? ctx.tx.selectFrom('catalog.section').select(['id', 'name', 'nameAr']).where('id', 'in', ids).execute()
    : Promise.resolve([])

/** Every suggestion the owner has set, with the name of what it follows. */
export async function upsells(ctx: Ctx): Promise<Upsell[]> {
  const rows = await ctx.tx.selectFrom('catalog.upsell').selectAll().orderBy('createdAt').execute()
  const of = (kind: string) => rows.filter((r) => r.targetKind === kind).map((r) => r.targetId)
  const named = new Map(
    [...(await itemsByIds(ctx, of('item'))), ...(await sectionsByIds(ctx, of('section')))].map((n) => [
      n.id,
      n,
    ]),
  )
  // A dish or category removed since leaves its rule behind, which nobody needs to see.
  return rows.flatMap((r) => {
    const target = named.get(r.targetId)
    return target
      ? {
          targetId: r.targetId,
          targetKind: r.targetKind as Upsell['targetKind'],
          targetName: target.name,
          targetNameAr: target.nameAr,
          itemIds: r.itemIds,
        }
      : []
  })
}

/** Sets or, with no dishes, removes what is suggested after a dish or category. */
export async function saveUpsell(ctx: Ctx, targetId: string, input: UpsellInput) {
  await lockMenus(ctx)
  const target =
    input.kind === 'item' ? await itemsByIds(ctx, [targetId]) : await sectionsByIds(ctx, [targetId])
  if (target.length === 0) throw notFound(input.kind === 'item' ? 'Item' : 'Section')
  const itemIds = [...new Set(input.itemIds)].filter((id) => id !== targetId)
  if ((await itemsByIds(ctx, itemIds)).length !== itemIds.length) throw notFound('Item')

  if (itemIds.length === 0) {
    await ctx.tx.deleteFrom('catalog.upsell').where('targetId', '=', targetId).execute()
  } else {
    // One row for each dish or category, also when two servers set it.
    await ctx.tx
      .insertInto('catalog.upsell')
      .values({
        id: sql<string>`platform.stable_id('catalog.upsell', ${ctx.companyId}, ${targetId})`,
        companyId: ctx.companyId,
        targetId,
        targetKind: input.kind,
        itemIds,
      })
      .onConflict((c) => c.column('id').doUpdateSet({ itemIds }))
      .execute()
  }
  await ctx.audit('catalog.upsell_saved', {
    entity: input.kind === 'item' ? 'item' : 'menu',
    entityId: targetId,
    details: { name: target[0]?.name, count: itemIds.length },
  })
  await menuChanged(ctx, targetId)
  return { ok: true as const }
}
