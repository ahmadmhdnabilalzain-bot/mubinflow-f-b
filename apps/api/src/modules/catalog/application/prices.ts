import type {
  BulkPriceChange,
  Channel,
  ItemType,
  PriceChangeRow,
  PriceRuleInput,
  PriceRuleRow,
  PriceWhere,
  WeeklySchedule,
} from '@mubinflow/contracts'
import { isOn } from '@mubinflow/core'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { newPrice } from '../domain/bulk.ts'
import { loadRules, recordRule } from './price-history.ts'
import { assertBranches, blankToNull, lockMenus, menuChanged, recordPrices } from './shared.ts'

export async function listPriceRules(ctx: Ctx): Promise<PriceRuleRow[]> {
  const rows = await ctx.tx
    .selectFrom('catalog.priceRule')
    .selectAll()
    .orderBy('status')
    .orderBy('name')
    .execute()
  return rows.map((r) => {
    const schedule = r.schedule as WeeklySchedule | null
    return {
      id: r.id,
      name: r.name,
      nameAr: r.nameAr,
      itemIds: r.itemIds,
      sectionIds: r.sectionIds,
      excludeItemIds: r.excludeItemIds,
      itemTypes: r.itemTypes as ItemType[],
      branchIds: r.branchIds,
      channels: r.channels as Channel[],
      areaIds: r.areaIds,
      guestTags: r.guestTags,
      schedule,
      kind: r.kind,
      value: r.value,
      priority: r.priority,
      status: r.status,
      onNow: r.status === 'active' && isOn(schedule, ctx.now),
    }
  })
}

export async function savePriceRule(ctx: Ctx, id: string, input: z.output<typeof PriceRuleInput>) {
  await lockMenus(ctx)
  if (input.branchIds) await assertBranches(ctx, input.branchIds)
  const values = {
    name: input.name,
    nameAr: blankToNull(input.nameAr),
    itemIds: input.itemIds,
    sectionIds: input.sectionIds,
    excludeItemIds: input.excludeItemIds ?? [],
    itemTypes: input.itemTypes,
    branchIds: input.branchIds,
    channels: input.channels,
    areaIds: input.areaIds,
    guestTags: [...new Set(input.guestTags)],
    schedule: input.schedule ? json(input.schedule) : null,
    kind: input.kind,
    value: input.value,
    priority: input.priority,
    status: 'active' as const,
  }
  const before = (await loadRules(ctx)).find((r) => r.id === id) ?? null
  await ctx.tx
    .insertInto('catalog.priceRule')
    .values({ id, companyId: ctx.companyId, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  await ctx.audit('catalog.offer_saved', {
    entity: 'priceRule',
    entityId: id,
    details: { name: input.name, kind: input.kind, value: input.value },
  })
  await recordRule(ctx, id, before, (await loadRules(ctx)).find((r) => r.id === id) ?? null)
  await ctx.emit('catalog.prices_changed', { itemIds: [] })
  await menuChanged(ctx, id)
  return { ok: true as const }
}

export async function archivePriceRule(ctx: Ctx, id: string) {
  await lockMenus(ctx)
  const before = (await loadRules(ctx)).find((r) => r.id === id) ?? null
  const row = await ctx.tx
    .updateTable('catalog.priceRule')
    .set({ status: 'archived' })
    .where('id', '=', id)
    .returning('name')
    .executeTakeFirst()
  if (!row) throw notFound('Offer')
  if (before) await recordRule(ctx, id, before, null)
  await ctx.audit('catalog.offer_ended', { entity: 'priceRule', entityId: id, details: { name: row.name } })
  await ctx.emit('catalog.prices_changed', { itemIds: [] })
  await menuChanged(ctx, id)
  return { ok: true as const }
}

type Change = z.output<typeof BulkPriceChange>

/** The items a bulk change covers, with their price now and after. Only those that would change. */
export async function previewPrices(ctx: Ctx, change: Change) {
  const inSections =
    change.sectionIds.length === 0
      ? []
      : await ctx.tx
          .selectFrom('catalog.sectionItem')
          .select('itemId')
          .where('sectionId', 'in', change.sectionIds)
          .execute()
  const picked = new Set([...change.itemIds, ...inSections.map((p) => p.itemId)])
  const items = await ctx.tx
    .selectFrom('catalog.item')
    .select(['id', 'name', 'nameAr', 'type', 'soldBy', 'priceFils'])
    .where('status', '=', 'active')
    .orderBy('name')
    .execute()
  return items
    .filter((i) => i.soldBy !== 'open')
    .filter((i) => change.all || picked.has(i.id) || change.itemTypes.includes(i.type as ItemType))
    .map((i) => ({
      itemId: i.id,
      name: i.name,
      nameAr: i.nameAr,
      oldFils: i.priceFils,
      newFils: newPrice(i.priceFils, change),
    }))
    .filter((row) => row.oldFils !== row.newFils)
}

/** Applies a change only if it still does what the person saw. */
export async function applyPrices(
  ctx: Ctx,
  change: Change,
  expected: readonly { itemId: string; oldFils: number; newFils: number }[],
) {
  await lockMenus(ctx)
  const rows = await previewPrices(ctx, change)
  const seen = new Map(expected.map((e) => [e.itemId, `${e.oldFils}:${e.newFils}`]))
  if (rows.length !== seen.size || rows.some((r) => seen.get(r.itemId) !== `${r.oldFils}:${r.newFils}`)) {
    throw conflict('prices_changed', 'Prices changed since the preview. Look again')
  }
  for (const row of rows) {
    await ctx.tx
      .updateTable('catalog.item')
      .set({ priceFils: row.newFils })
      .where('id', '=', row.itemId)
      .execute()
  }
  await recordPrices(
    ctx,
    'bulk',
    rows.map((r) => ({ itemId: r.itemId, itemName: r.name, oldFils: r.oldFils, newFils: r.newFils })),
  )
  await ctx.audit('catalog.prices_changed', {
    details: { count: rows.length, kind: change.kind, value: change.value },
  })
  await menuChanged(ctx)
  return { changed: rows.length }
}

export async function priceHistory(ctx: Ctx, itemId?: string): Promise<PriceChangeRow[]> {
  let query = ctx.tx
    .selectFrom('catalog.priceChange')
    .select([
      'id',
      'itemId',
      'itemName',
      'optionName',
      'oldFils',
      'newFils',
      'at',
      'byName',
      'source',
      'place',
    ])
    .orderBy('at', 'desc')
    .orderBy('id', 'desc')
    .limit(1000)
  if (itemId) query = query.where('itemId', '=', itemId)
  const rows = await query.execute()
  return rows.map(({ place, ...row }) => ({ ...row, where: place as PriceWhere | null }))
}
