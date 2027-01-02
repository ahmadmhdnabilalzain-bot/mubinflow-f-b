import type { Diet, ItemChanges, ItemsEdit, PlannedChangeRow } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { sql } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { AppError, conflict, invalid, notFound } from '../../../platform/errors.ts'
import { keepingLiveMenusLawful } from './checks.ts'
import { lockMenus, menuChanged, type PriceChange, recordPrices } from './shared.ts'

/** Makes one change to many items. Returns how many it touched. */
async function apply(ctx: Ctx, itemIds: readonly string[], changes: ItemChanges): Promise<number> {
  const items = await ctx.tx
    .selectFrom('catalog.item')
    .select(['id', 'name', 'priceFils', 'diets', 'soldBy'])
    .where('id', 'in', itemIds)
    .forUpdate()
    .execute()
  const prices: PriceChange[] = []
  await keepingLiveMenusLawful(
    ctx,
    async () => {
      for (const item of items) {
        const diets = new Set([...item.diets, ...(changes.addDiets ?? [])])
        for (const diet of changes.removeDiets ?? []) diets.delete(diet)
        // A dish whose price the cashier types has none to set.
        const priceFils = item.soldBy === 'open' ? undefined : changes.priceFils
        if (priceFils !== undefined && priceFils !== item.priceFils) {
          prices.push({ itemId: item.id, itemName: item.name, oldFils: item.priceFils, newFils: priceFils })
        }
        await ctx.tx
          .updateTable('catalog.item')
          .set({
            diets: [...diets] as Diet[],
            ...(priceFils !== undefined ? { priceFils } : {}),
            ...(changes.prepArea ? { prepArea: changes.prepArea } : {}),
            ...(changes.vatCategory ? { vatCategory: changes.vatCategory } : {}),
            ...(changes.status ? { status: changes.status } : {}),
          })
          .where('id', '=', item.id)
          .execute()
      }
    },
    // Taking a dish away can empty a set menu that is not among the items named here, so look at everything.
    changes.status ? undefined : () => itemIds,
  )
  await recordPrices(ctx, 'bulk', prices)
  await ctx.audit('catalog.items_changed', { details: { count: items.length, changes } })
  await menuChanged(ctx)
  return items.length
}

const changesPrice = (changes: ItemChanges) => changes.priceFils !== undefined

export async function editItems(ctx: Ctx, input: z.output<typeof ItemsEdit>) {
  if (changesPrice(input.changes)) ctx.require('catalog.manage_prices')
  await lockMenus(ctx)
  const itemIds = [...new Set(input.itemIds)]
  if (!input.onDate) return { changed: await apply(ctx, itemIds, input.changes), planned: false }
  if (input.onDate <= localDate(ctx.now))
    throw invalid('date_passed', 'Choose a day to come, or change them now')
  await ctx.tx
    .insertInto('catalog.plannedChange')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      onDate: input.onDate,
      itemIds,
      changes: json(input.changes),
      byName: ctx.actor.name,
    })
    .execute()
  await ctx.audit('catalog.change_planned', { details: { count: itemIds.length, onDate: input.onDate } })
  await menuChanged(ctx)
  return { changed: itemIds.length, planned: true }
}

export async function listPlanned(ctx: Ctx): Promise<PlannedChangeRow[]> {
  const rows = await ctx.tx
    .selectFrom('catalog.plannedChange')
    .selectAll()
    .orderBy('onDate', 'desc')
    .orderBy('createdAt', 'desc')
    .limit(100)
    .execute()
  const ids = [...new Set(rows.flatMap((r) => r.itemIds))]
  const names = new Map(
    (ids.length === 0
      ? []
      : await ctx.tx
          .selectFrom('catalog.item')
          .select(['id', 'name', 'nameAr'])
          .where('id', 'in', ids)
          .execute()
    ).map((i) => [i.id, { name: i.name, nameAr: i.nameAr }]),
  )
  return rows.map((r) => ({
    id: r.id,
    onDate: r.onDate,
    changes: r.changes as ItemChanges,
    items: r.itemIds.flatMap((id) => names.get(id) ?? []),
    byName: r.byName,
    status: r.status,
    problem: r.problem,
  }))
}

export async function cancelPlanned(ctx: Ctx, id: string) {
  await lockMenus(ctx)
  const row = await ctx.tx
    .selectFrom('catalog.plannedChange')
    .select('status')
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Change')
  if (row.status !== 'waiting') throw conflict('already_done', 'This change was already made or cancelled')
  await ctx.tx
    .updateTable('catalog.plannedChange')
    .set({ status: 'cancelled' })
    .where('id', '=', id)
    .execute()
  await menuChanged(ctx)
  return { ok: true as const }
}

/**
 * Makes the changes whose day has come, oldest first. One that the law no longer allows is marked and left, and
 * the people who plan menus are told, instead of holding up the rest.
 */
export async function applyDueChanges(ctx: Ctx): Promise<void> {
  await lockMenus(ctx)
  const due = await ctx.tx
    .selectFrom('catalog.plannedChange')
    .selectAll()
    .where('status', '=', 'waiting')
    .where('onDate', '<=', localDate(ctx.now))
    .orderBy('onDate')
    .orderBy('createdAt')
    .execute()
  for (const change of due) {
    await sql`savepoint planned_change`.execute(ctx.tx)
    let failure: string | null = null
    try {
      await apply(ctx, change.itemIds, change.changes as ItemChanges)
      await sql`release savepoint planned_change`.execute(ctx.tx)
    } catch (error) {
      // Only what the rules refuse is set aside. Anything else is tried again next time.
      if (!(error instanceof AppError)) throw error
      await sql`rollback to savepoint planned_change`.execute(ctx.tx)
      failure = error.code
    }
    await ctx.tx
      .updateTable('catalog.plannedChange')
      .set({
        status: failure ? 'failed' : 'done',
        problem: failure,
        appliedAt: ctx.now.toISOString(),
      })
      .where('id', '=', change.id)
      .execute()
    if (failure) {
      await ctx.notify({
        kind: 'catalog.change_failed',
        severity: 'warning',
        permission: 'catalog.manage_menu',
        link: '/menu/items',
        dedupeKey: `catalog.change_failed:${change.id}`,
      })
    }
  }
}
