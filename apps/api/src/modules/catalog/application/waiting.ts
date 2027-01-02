/**
 * Dishes that wait for a person's check before they may go on a selling menu. The law asks that allergens are marked
 * on what is sold, so nothing from a file goes on unread; one press confirms as many as were read.
 */
import type { WaitingDish } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { AppError } from '../../../platform/errors.ts'
import { keepingLiveMenusLawful } from './checks.ts'
import { sectionFor } from './import.ts'
import { getItem, updateItem } from './items.ts'
import { placeItems } from './menus.ts'
import { lockMenus, menuChanged } from './shared.ts'

export async function keepWaiting(
  ctx: Ctx,
  place: { menuId: string; itemId: string; section: string; sectionAr: string | null },
): Promise<void> {
  const where = { section: place.section, sectionAr: place.sectionAr }
  await ctx.tx
    .insertInto('catalog.waitingPlace')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      menuId: place.menuId,
      itemId: place.itemId,
      ...where,
    })
    .onConflict((c) => c.columns(['menuId', 'itemId']).doUpdateSet(where))
    .execute()
}

const rows = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('catalog.waitingPlace as w')
    .innerJoin('catalog.item as i', 'i.id', 'w.itemId')
    .innerJoin('catalog.menu as m', 'm.id', 'w.menuId')
    .select([
      'w.id',
      'w.menuId',
      'w.itemId',
      'w.section',
      'w.sectionAr',
      'i.name',
      'i.nameAr',
      'i.allergens',
      'i.containsPork',
      'i.containsAlcohol',
      'm.name as menuName',
    ])
    .where('i.status', '=', 'active')
    .where('m.status', '<>', 'archived')
    // One that somebody has put on the menu by hand waits no more.
    .where(
      sql<boolean>`not exists (select 1 from catalog.section_item p join catalog.section s on s.id = p.section_id
        where s.menu_id = w.menu_id and p.item_id = w.item_id)`,
    )
    .orderBy('i.name')
    .orderBy('w.id')

export async function waitingDishes(ctx: Ctx): Promise<WaitingDish[]> {
  return (await rows(ctx).limit(2_000).execute()).map((r) => ({
    ...r,
    allergens: r.allergens as WaitingDish['allergens'],
  }))
}

/** Marks these as checked by this person and puts them where the file said. Each stands on its own. */
export async function confirmDishes(ctx: Ctx, ids: readonly string[]) {
  await lockMenus(ctx)
  const chosen = await rows(ctx)
    .where('w.id', 'in', [...ids])
    .execute()
  const refused: { name: string; code: string }[] = []
  for (const dish of chosen) {
    await sql`savepoint confirm_dish`.execute(ctx.tx)
    try {
      const { id: _, status: __, version: ___, placements: ____, ...item } = await getItem(ctx, dish.itemId)
      await updateItem(ctx, dish.itemId, { ...item, allergensConfirmed: true })
      const sectionId = await sectionFor(ctx, dish.menuId, dish.section, dish.sectionAr ?? undefined)
      await keepingLiveMenusLawful(
        ctx,
        () => placeItems(ctx, sectionId, [dish.itemId]),
        () => [dish.itemId],
      )
      await ctx.tx.deleteFrom('catalog.waitingPlace').where('id', '=', dish.id).execute()
      await sql`release savepoint confirm_dish`.execute(ctx.tx)
    } catch (error) {
      if (!(error instanceof AppError) || error.status === 403) throw error
      await sql`rollback to savepoint confirm_dish`.execute(ctx.tx)
      refused.push({ name: dish.name, code: error.code })
    }
  }
  const confirmed = chosen.length - refused.length
  await ctx.audit('catalog.dishes_confirmed', { details: { count: confirmed } })
  await menuChanged(ctx)
  return { confirmed, refused }
}
