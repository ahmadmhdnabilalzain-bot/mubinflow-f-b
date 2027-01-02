import type { MenuChange, MenuVersionRow, WeeklySchedule } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { notFound } from '../../../platform/errors.ts'
import { changesBetween, type MenuSnapshot } from '../domain/versions.ts'
import { keepingLiveMenusLawful } from './checks.ts'
import { getMenu } from './menus.ts'
import { styleColumns } from './section-style.ts'
import { lockMenus, menuChanged, type PriceChange, recordPrices } from './shared.ts'

async function snapshotOf(ctx: Ctx, menuId: string): Promise<MenuSnapshot> {
  const menu = await getMenu(ctx, menuId)
  return {
    name: menu.name,
    nameAr: menu.nameAr,
    channels: menu.channels,
    branchIds: menu.branchIds,
    schedule: menu.schedule,
    sections: menu.sections.map((s) => ({
      id: s.id,
      name: s.name,
      nameAr: s.nameAr,
      style: {
        note: s.note,
        noteAr: s.noteAr,
        layout: s.layout,
        addGroupId: s.addGroupId,
        pictureFileId: s.pictureFileId,
        featuredItemId: s.featuredItemId,
        subgroups: s.subgroups,
      },
      items: s.items.map((i) => ({ id: i.id, name: i.name, nameAr: i.nameAr, priceFils: i.priceFils })),
    })),
  }
}

/** Keeps the menu as it is now. Called when it is published. */
export async function keepVersion(ctx: Ctx, menuId: string): Promise<void> {
  await ctx.tx
    .insertInto('catalog.menuVersion')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      menuId,
      at: ctx.now.toISOString(),
      byName: ctx.actor.name,
      snapshot: json(await snapshotOf(ctx, menuId)),
    })
    .execute()
}

const versionsOf = (ctx: Ctx, menuId: string) =>
  ctx.tx
    .selectFrom('catalog.menuVersion')
    .selectAll()
    .where('menuId', '=', menuId)
    .orderBy('at', 'desc')
    .orderBy('id', 'desc')

export async function menuChanges(
  ctx: Ctx,
  menuId: string,
): Promise<{ since: string | null; changes: MenuChange[] }> {
  const last = await versionsOf(ctx, menuId).limit(1).executeTakeFirst()
  const now = await snapshotOf(ctx, menuId)
  const before = (last?.snapshot as MenuSnapshot | undefined) ?? { ...now, sections: [] }
  return { since: last?.at ?? null, changes: changesBetween(before, now) }
}

export async function listVersions(ctx: Ctx, menuId: string): Promise<MenuVersionRow[]> {
  const rows = await versionsOf(ctx, menuId).limit(50).execute()
  return rows.map((r) => ({
    id: r.id,
    at: r.at,
    byName: r.byName,
    itemCount: new Set((r.snapshot as MenuSnapshot).sections.flatMap((s) => s.items.map((i) => i.id))).size,
  }))
}

/**
 * Puts the menu back as it was: where and when it is sold, its sections, what is in them, and the prices of
 * those dishes. A dish that was archived since stays archived. Names and recipes of dishes are not touched.
 */
export async function restoreVersion(ctx: Ctx, menuId: string, versionId: string) {
  await lockMenus(ctx)
  const row = await versionsOf(ctx, menuId).where('id', '=', versionId).executeTakeFirst()
  if (!row) throw notFound('Version')
  const was = row.snapshot as MenuSnapshot
  const { tx, companyId } = ctx
  const ids = [...new Set(was.sections.flatMap((s) => s.items.map((i) => i.id)))]
  const items =
    ids.length === 0
      ? []
      : await tx
          .selectFrom('catalog.item')
          .select(['id', 'name', 'priceFils'])
          .where('id', 'in', ids)
          .where('status', '=', 'active')
          .execute()
  const now = new Map(items.map((i) => [i.id, i]))
  const prices: PriceChange[] = []
  for (const item of new Map(was.sections.flatMap((s) => s.items.map((i) => [i.id, i]))).values()) {
    const current = now.get(item.id)
    if (current && current.priceFils !== item.priceFils) {
      prices.push({
        itemId: item.id,
        itemName: current.name,
        oldFils: current.priceFils,
        newFils: item.priceFils,
      })
    }
  }
  if (prices.length > 0) ctx.require('catalog.manage_prices')

  await keepingLiveMenusLawful(ctx, async () => {
    await tx
      .updateTable('catalog.menu')
      .set({
        name: was.name,
        nameAr: was.nameAr,
        channels: was.channels,
        branchIds: was.branchIds,
        schedule: was.schedule ? json(was.schedule as WeeklySchedule) : null,
      })
      .where('id', '=', menuId)
      .execute()
    const keep = was.sections.map((s) => s.id)
    let gone = tx.deleteFrom('catalog.section').where('menuId', '=', menuId)
    if (keep.length > 0) gone = gone.where('id', 'not in', keep)
    await gone.execute()
    for (const [position, section] of was.sections.entries()) {
      // A version kept before sections had a style leaves the style as it is.
      const values = {
        name: section.name,
        nameAr: section.nameAr,
        position,
        ...styleColumns(section.style ?? {}),
      }
      await tx
        .insertInto('catalog.section')
        .values({ id: section.id, companyId, menuId, ...values })
        .onConflict((c) => c.column('id').doUpdateSet(values))
        .execute()
      await tx.deleteFrom('catalog.sectionItem').where('sectionId', '=', section.id).execute()
      const placed = section.items.filter((i) => now.has(i.id))
      if (placed.length === 0) continue
      await tx
        .insertInto('catalog.sectionItem')
        .values(
          placed.map((i, at) => ({
            id: ctx.newId(),
            companyId,
            sectionId: section.id,
            itemId: i.id,
            position: at,
          })),
        )
        .execute()
    }
    for (const price of prices) {
      await tx
        .updateTable('catalog.item')
        .set({ priceFils: price.newFils })
        .where('id', '=', price.itemId)
        .execute()
    }
  })
  await recordPrices(ctx, 'bulk', prices)
  await ctx.audit('catalog.menu_restored', { entity: 'menu', entityId: menuId, details: { name: was.name } })
  await menuChanged(ctx, menuId)
  return { ok: true as const }
}
