import type {
  Channel,
  CheckProblem,
  ItemType,
  MenuDetail,
  MenuInput,
  MenuSummary,
  SoldBy,
  WeeklySchedule,
} from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { listBrands } from '../../identity/index.ts'
import { keepingLiveMenusLawful, problemsOf } from './checks.ts'
import {
  assertStyleReferences,
  type SectionStyleRow,
  type StyleInput,
  styleColumns,
  styleOf,
} from './section-style.ts'
import { assertBranches, blankToNull, lockMenus, menuChanged } from './shared.ts'
import { keepVersion } from './versions.ts'

type SectionName = { name: string; nameAr?: string | null | undefined } & StyleInput

async function menuRow(ctx: Ctx, id: string) {
  const row = await ctx.tx.selectFrom('catalog.menu').selectAll().where('id', '=', id).executeTakeFirst()
  if (!row) throw notFound('Menu')
  return row
}

async function sectionRow(ctx: Ctx, id: string) {
  const row = await ctx.tx.selectFrom('catalog.section').selectAll().where('id', '=', id).executeTakeFirst()
  if (!row) throw notFound('Section')
  return row
}

export async function listMenus(ctx: Ctx): Promise<MenuSummary[]> {
  const menus = await ctx.tx
    .selectFrom('catalog.menu')
    .selectAll()
    .orderBy('position')
    .orderBy('createdAt')
    .execute()
  const counts = await ctx.tx
    .selectFrom('catalog.section as s')
    .leftJoin('catalog.sectionItem as p', 'p.sectionId', 's.id')
    .leftJoin('catalog.item as i', (j) => j.onRef('i.id', '=', 'p.itemId').on('i.status', '=', 'active'))
    .select(({ fn }) => [
      's.menuId',
      fn.count<number>('s.id').distinct().as('sections'),
      fn.count<number>('i.id').distinct().as('items'),
    ])
    .groupBy('s.menuId')
    .execute()
  return menus.map((m) => {
    const count = counts.find((c) => c.menuId === m.id)
    return {
      id: m.id,
      brandId: m.brandId,
      name: m.name,
      nameAr: m.nameAr,
      channels: m.channels as Channel[],
      branchIds: m.branchIds,
      schedule: m.schedule as WeeklySchedule | null,
      status: m.status,
      sectionCount: Number(count?.sections ?? 0),
      itemCount: Number(count?.items ?? 0),
    }
  })
}

export async function getMenu(ctx: Ctx, id: string): Promise<MenuDetail> {
  const summary = (await listMenus(ctx)).find((m) => m.id === id)
  if (!summary) throw notFound('Menu')
  const sections = await ctx.tx
    .selectFrom('catalog.section')
    .select([
      'id',
      'name',
      'nameAr',
      'note',
      'noteAr',
      'layout',
      'addGroupId',
      'pictureFileId',
      'featuredItemId',
      'subgroups',
    ])
    .where('menuId', '=', id)
    .orderBy('position')
    .orderBy('createdAt')
    .execute()
  const items = await ctx.tx
    .selectFrom('catalog.sectionItem as p')
    .innerJoin('catalog.item as i', 'i.id', 'p.itemId')
    .innerJoin('catalog.section as s', 's.id', 'p.sectionId')
    .select([
      'p.sectionId',
      'i.id',
      'i.name',
      'i.nameAr',
      'i.type',
      'i.soldBy',
      'i.priceFils',
      'i.imageFileId',
      'i.status',
    ])
    .where('s.menuId', '=', id)
    .where('i.status', '=', 'active')
    .orderBy('p.position')
    .orderBy('p.createdAt')
    .execute()
  return {
    ...summary,
    sections: sections.map((s) => ({
      id: s.id,
      name: s.name,
      nameAr: s.nameAr,
      ...styleOf(s),
      items: items
        .filter((i) => i.sectionId === s.id)
        .map(({ sectionId: _, ...i }) => ({ ...i, type: i.type as ItemType, soldBy: i.soldBy as SoldBy })),
    })),
  }
}

async function menuColumns(ctx: Ctx, input: z.output<typeof MenuInput>) {
  if (!(await listBrands(ctx)).some((b) => b.id === input.brandId)) throw notFound('Brand')
  if (input.branchIds) await assertBranches(ctx, input.branchIds)
  return {
    brandId: input.brandId,
    name: input.name,
    nameAr: blankToNull(input.nameAr),
    channels: input.channels,
    branchIds: input.branchIds,
    schedule: input.schedule ? json(input.schedule) : null,
  }
}

async function nextMenuPosition(ctx: Ctx): Promise<number> {
  const last = await ctx.tx
    .selectFrom('catalog.menu')
    .select(({ fn }) => fn.max('position').as('position'))
    .executeTakeFirst()
  return (last?.position ?? -1) + 1
}

export async function createMenu(ctx: Ctx, input: z.output<typeof MenuInput>): Promise<{ id: string }> {
  await lockMenus(ctx)
  const id = ctx.newId()
  await ctx.tx
    .insertInto('catalog.menu')
    .values({
      id,
      companyId: ctx.companyId,
      position: await nextMenuPosition(ctx),
      ...(await menuColumns(ctx, input)),
    })
    .execute()
  await ctx.audit('catalog.menu_created', { entity: 'menu', entityId: id, details: { name: input.name } })
  await menuChanged(ctx, id)
  return { id }
}

export async function updateMenu(ctx: Ctx, id: string, input: z.output<typeof MenuInput>) {
  await lockMenus(ctx)
  const before = await menuRow(ctx, id)
  // Items belong to a brand, so a menu with items cannot move to another one.
  if (before.brandId !== input.brandId) {
    const placed = await ctx.tx
      .selectFrom('catalog.sectionItem as p')
      .innerJoin('catalog.section as s', 's.id', 'p.sectionId')
      .select('p.id')
      .where('s.menuId', '=', id)
      .executeTakeFirst()
    if (placed) throw invalid('menu_has_items', 'Take the items out before moving the menu to another brand')
  }
  const columns = await menuColumns(ctx, input)
  await keepingLiveMenusLawful(ctx, () =>
    ctx.tx.updateTable('catalog.menu').set(columns).where('id', '=', id).execute(),
  )
  await ctx.audit('catalog.menu_changed', { entity: 'menu', entityId: id, details: { name: input.name } })
  await menuChanged(ctx, id)
  return { ok: true as const }
}

export async function copyMenu(ctx: Ctx, id: string): Promise<{ id: string }> {
  await lockMenus(ctx)
  const menu = await menuRow(ctx, id)
  const copy = ctx.newId()
  await ctx.tx
    .insertInto('catalog.menu')
    .values({
      id: copy,
      companyId: ctx.companyId,
      brandId: menu.brandId,
      name: `${menu.name} (2)`,
      nameAr: menu.nameAr ? `${menu.nameAr} (2)` : null,
      channels: menu.channels,
      branchIds: menu.branchIds,
      schedule: menu.schedule ? json(menu.schedule) : null,
      position: await nextMenuPosition(ctx),
    })
    .execute()
  const sections = await ctx.tx.selectFrom('catalog.section').selectAll().where('menuId', '=', id).execute()
  for (const section of sections) {
    const sectionId = ctx.newId()
    await ctx.tx
      .insertInto('catalog.section')
      .values({
        id: sectionId,
        companyId: ctx.companyId,
        menuId: copy,
        name: section.name,
        nameAr: section.nameAr,
        position: section.position,
        ...styleColumns(styleOf(section as SectionStyleRow)),
      })
      .execute()
    const placed = await ctx.tx
      .selectFrom('catalog.sectionItem')
      .select(['itemId', 'position'])
      .where('sectionId', '=', section.id)
      .execute()
    if (placed.length === 0) continue
    // The items themselves are shared: a price changed once changes on both menus.
    await ctx.tx
      .insertInto('catalog.sectionItem')
      .values(placed.map((p) => ({ id: ctx.newId(), companyId: ctx.companyId, sectionId, ...p })))
      .execute()
  }
  await ctx.audit('catalog.menu_copied', { entity: 'menu', entityId: copy, details: { name: menu.name } })
  await menuChanged(ctx, copy)
  return { id: copy }
}

export async function publishMenu(ctx: Ctx, id: string) {
  await lockMenus(ctx)
  const menu = await menuRow(ctx, id)
  const errors = (await problemsOf(ctx, [id])).filter((p) => p.severity === 'error')
  if (errors.length > 0) {
    throw invalid('menu_not_ready', 'Fix what is listed before publishing', { problems: errors })
  }
  // Whoever may change menus but not publish them asks somebody who may.
  await ctx.allow('catalog.publish_menu')
  await ctx.tx.updateTable('catalog.menu').set({ status: 'live' }).where('id', '=', id).execute()
  await keepVersion(ctx, id)
  await ctx.emit('catalog.menu_published', { menuIds: [id] })
  await ctx.audit('catalog.menu_published', { entity: 'menu', entityId: id, details: { name: menu.name } })
  await menuChanged(ctx, id)
  return { ok: true as const }
}

export async function setMenuStatus(ctx: Ctx, id: string, status: 'draft' | 'archived') {
  await lockMenus(ctx)
  const menu = await menuRow(ctx, id)
  await ctx.tx.updateTable('catalog.menu').set({ status }).where('id', '=', id).execute()
  const action = status === 'draft' ? 'catalog.menu_unpublished' : 'catalog.menu_archived'
  await ctx.audit(action, { entity: 'menu', entityId: id, details: { name: menu.name } })
  await menuChanged(ctx, id)
  return { ok: true as const }
}

export async function checkOneMenu(ctx: Ctx, id: string): Promise<CheckProblem[]> {
  await menuRow(ctx, id)
  return problemsOf(ctx, [id])
}

export async function reorderMenus(ctx: Ctx, ids: readonly string[]) {
  await lockMenus(ctx)
  for (const [position, id] of ids.entries()) {
    await ctx.tx.updateTable('catalog.menu').set({ position }).where('id', '=', id).execute()
  }
  await menuChanged(ctx)
  return { ok: true as const }
}

export async function createSection(ctx: Ctx, menuId: string, input: SectionName): Promise<{ id: string }> {
  await lockMenus(ctx)
  await menuRow(ctx, menuId)
  await assertStyleReferences(ctx, input)
  const last = await ctx.tx
    .selectFrom('catalog.section')
    .select(({ fn }) => fn.max('position').as('position'))
    .where('menuId', '=', menuId)
    .executeTakeFirst()
  const id = ctx.newId()
  await ctx.tx
    .insertInto('catalog.section')
    .values({
      id,
      companyId: ctx.companyId,
      menuId,
      name: input.name,
      nameAr: blankToNull(input.nameAr),
      position: (last?.position ?? -1) + 1,
      ...styleColumns(input),
    })
    .execute()
  await menuChanged(ctx, menuId)
  return { id }
}

export async function updateSection(ctx: Ctx, id: string, input: SectionName) {
  await lockMenus(ctx)
  const section = await sectionRow(ctx, id)
  await assertStyleReferences(ctx, input)
  await keepingLiveMenusLawful(ctx, () =>
    ctx.tx
      .updateTable('catalog.section')
      .set({ name: input.name, nameAr: blankToNull(input.nameAr), ...styleColumns(input) })
      .where('id', '=', id)
      .execute(),
  )
  await menuChanged(ctx, section.menuId)
  return { ok: true as const }
}

export async function deleteSection(ctx: Ctx, id: string) {
  await lockMenus(ctx)
  const section = await sectionRow(ctx, id)
  await ctx.tx.deleteFrom('catalog.section').where('id', '=', id).execute()
  await ctx.audit('catalog.section_removed', {
    entity: 'menu',
    entityId: section.menuId,
    details: { name: section.name },
  })
  await menuChanged(ctx, section.menuId)
  return { ok: true as const }
}

export async function reorderSections(ctx: Ctx, menuId: string, ids: readonly string[]) {
  await lockMenus(ctx)
  await menuRow(ctx, menuId)
  for (const [position, id] of ids.entries()) {
    await ctx.tx
      .updateTable('catalog.section')
      .set({ position })
      .where('id', '=', id)
      .where('menuId', '=', menuId)
      .execute()
  }
  await menuChanged(ctx, menuId)
  return { ok: true as const }
}

/** Puts items at the end of a section. An item already there stays where it is. */
export async function placeItems(ctx: Ctx, sectionId: string, itemIds: readonly string[]): Promise<void> {
  const section = await ctx.tx
    .selectFrom('catalog.section as s')
    .innerJoin('catalog.menu as m', 'm.id', 's.menuId')
    .select(['s.id', 'm.brandId'])
    .where('s.id', '=', sectionId)
    .executeTakeFirst()
  if (!section) throw notFound('Section')
  const found = await ctx.tx
    .selectFrom('catalog.item')
    .select('id')
    .where('id', 'in', itemIds)
    .where('brandId', '=', section.brandId)
    .where('status', '=', 'active')
    .execute()
  if (found.length !== new Set(itemIds).size) {
    throw invalid('item_not_of_brand', 'Only items of the same brand can go on this menu')
  }
  const last = await ctx.tx
    .selectFrom('catalog.sectionItem')
    .select(({ fn }) => fn.max('position').as('position'))
    .where('sectionId', '=', sectionId)
    .executeTakeFirst()
  const first = (last?.position ?? -1) + 1
  await ctx.tx
    .insertInto('catalog.sectionItem')
    .values(
      [...new Set(itemIds)].map((itemId, i) => ({
        id: ctx.newId(),
        companyId: ctx.companyId,
        sectionId,
        itemId,
        position: first + i,
      })),
    )
    .onConflict((c) => c.columns(['sectionId', 'itemId']).doNothing())
    .execute()
}

export async function addToSection(ctx: Ctx, sectionId: string, itemIds: readonly string[]) {
  await lockMenus(ctx)
  await keepingLiveMenusLawful(
    ctx,
    () => placeItems(ctx, sectionId, itemIds),
    () => itemIds,
  )
  await menuChanged(ctx)
  return { ok: true as const }
}

export async function removeFromSection(ctx: Ctx, sectionId: string, itemId: string) {
  await lockMenus(ctx)
  await sectionRow(ctx, sectionId)
  await ctx.tx
    .deleteFrom('catalog.sectionItem')
    .where('sectionId', '=', sectionId)
    .where('itemId', '=', itemId)
    .execute()
  await menuChanged(ctx)
  return { ok: true as const }
}

export async function reorderItems(ctx: Ctx, sectionId: string, itemIds: readonly string[]) {
  await lockMenus(ctx)
  await sectionRow(ctx, sectionId)
  for (const [position, itemId] of itemIds.entries()) {
    await ctx.tx
      .updateTable('catalog.sectionItem')
      .set({ position })
      .where('sectionId', '=', sectionId)
      .where('itemId', '=', itemId)
      .execute()
  }
  await menuChanged(ctx)
  return { ok: true as const }
}
