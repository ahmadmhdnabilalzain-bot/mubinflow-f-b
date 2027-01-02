import type { Diet, ItemChanges, ItemsEdit, PlannedChangeRow, ReplacedPrice } from '@mubinflow/contracts'
import { localDate, localTime } from '@mubinflow/core'
import { sql } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { AppError, conflict, invalid, notFound } from '../../../platform/errors.ts'
import { keepingLiveMenusLawful } from './checks.ts'
import { lockMenus, menuChanged, type PriceChange, recordPrices } from './shared.ts'

/** Makes one change to many items. Returns how many it touched. */
async function apply(
  ctx: Ctx,
  itemIds: readonly string[],
  changes: ItemChanges,
  plannedBy?: string,
): Promise<number> {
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
        const priceFils =
          item.soldBy === 'open' ? undefined : (changes.prices?.[item.id] ?? changes.priceFils)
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
  await recordPrices(ctx, plannedBy ? 'planned' : 'bulk', prices, plannedBy)
  await ctx.audit(plannedBy ? 'catalog.planned_applied' : 'catalog.items_changed', {
    // The name is what the activity log shows under the entry.
    details: { count: items.length, changes, ...(plannedBy ? { name: plannedBy } : {}) },
  })
  await menuChanged(ctx)
  return items.length
}

const changesPrice = (changes: ItemChanges) => changes.priceFils !== undefined || changes.prices !== undefined

/** Refuses when a dish no longer costs what the person saw, so that nobody's newer price is written over. */
async function assertAsSeen(ctx: Ctx, expected: Readonly<Record<string, number>>) {
  const ids = Object.keys(expected)
  if (ids.length === 0) return
  const items = await ctx.tx
    .selectFrom('catalog.item')
    .select(['id', 'priceFils'])
    .where('id', 'in', ids)
    .forUpdate()
    .execute()
  if (items.length !== ids.length || items.some((i) => expected[i.id] !== i.priceFils)) {
    throw conflict('prices_changed', 'Prices changed in the meantime. Look again')
  }
}

export async function editItems(ctx: Ctx, input: z.output<typeof ItemsEdit>) {
  if (changesPrice(input.changes)) ctx.require('catalog.manage_prices')
  await lockMenus(ctx)
  const itemIds = [...new Set(input.itemIds)]
  if (!input.onDate) {
    if (input.expected) await assertAsSeen(ctx, input.expected)
    return { changed: await apply(ctx, itemIds, input.changes), planned: false, replaced: [] }
  }
  const now = `${localDate(ctx.now)} ${localTime(ctx.now)}`
  if (`${input.onDate} ${input.atTime ?? '00:00'}` <= now) {
    throw invalid('date_passed', 'Choose a time to come, or change them now')
  }
  // Sent again because the answer was lost: it is already waiting.
  const sent = input.requestId
    ? await ctx.tx
        .selectFrom('catalog.plannedChange')
        .select(['status', 'itemIds'])
        .where('id', '=', input.requestId)
        .executeTakeFirst()
    : undefined
  if (sent && sent.status !== 'cancelled') {
    return { changed: sent.itemIds.length, planned: true, replaced: [] }
  }
  const replaced = changesPrice(input.changes)
    ? await takeOverPrices(ctx, input.onDate, itemIds, input.changes)
    : []
  await ctx.tx
    .insertInto('catalog.plannedChange')
    .values({
      id: (!sent && input.requestId) || ctx.newId(),
      companyId: ctx.companyId,
      onDate: input.onDate,
      atTime: input.atTime,
      itemIds,
      changes: json(input.changes),
      byName: ctx.actor.name,
      createdAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('catalog.change_planned', { details: { count: itemIds.length, onDate: input.onDate } })
  await menuChanged(ctx)
  return { changed: itemIds.length, planned: true, replaced }
}

const priceIn = (changes: ItemChanges, itemId: string) => changes.prices?.[itemId] ?? changes.priceFils

/**
 * A dish has one planned price for a day. Takes the dishes about to get a new one out of the changes already waiting
 * for that day, and tells which prices those were. What else such a change does stays. The caller holds the menus' lock.
 */
async function takeOverPrices(
  ctx: Ctx,
  onDate: string,
  itemIds: readonly string[],
  next: ItemChanges,
): Promise<ReplacedPrice[]> {
  const priced = new Set(itemIds.filter((id) => priceIn(next, id) !== undefined))
  const waiting = await ctx.tx
    .selectFrom('catalog.plannedChange')
    .selectAll()
    .where('status', '=', 'waiting')
    .where('onDate', '=', onDate)
    .forUpdate()
    .execute()
  const replaced: ReplacedPrice[] = []
  for (const row of waiting) {
    const changes = row.changes as ItemChanges
    const taken = row.itemIds.filter((id) => priced.has(id) && priceIn(changes, id) !== undefined)
    if (taken.length === 0) continue
    const names = await ctx.tx
      .selectFrom('catalog.item')
      .select(['id', 'name', 'nameAr'])
      .where('id', 'in', taken)
      .execute()
    for (const item of names) {
      replaced.push({
        itemName: item.name,
        itemNameAr: item.nameAr,
        priceFils: priceIn(changes, item.id) as number,
        byName: row.byName,
        plannedAt: row.createdAt,
      })
    }
    const { priceFils: _, prices: __, ...rest } = changes
    const prices = Object.fromEntries(
      row.itemIds.flatMap((id) => {
        const fils = priceIn(changes, id)
        return fils === undefined || taken.includes(id) ? [] : [[id, fils] as const]
      }),
    )
    const kept = Object.keys(prices).length > 0 ? { ...rest, prices } : rest
    const onlyPrices = Object.keys(rest).length === 0
    const items = onlyPrices ? row.itemIds.filter((id) => id in prices) : row.itemIds
    await ctx.tx
      .updateTable('catalog.plannedChange')
      .set(
        onlyPrices && items.length === 0 ? { status: 'cancelled' } : { itemIds: items, changes: json(kept) },
      )
      .where('id', '=', row.id)
      .execute()
    await ctx.audit('catalog.planned_replaced', {
      entity: 'plannedChange',
      entityId: row.id,
      details: { name: names.map((n) => n.name).join(', '), plannedBy: row.byName, onDate },
    })
  }
  return replaced
}

export async function listPlanned(ctx: Ctx): Promise<PlannedChangeRow[]> {
  const rows = await ctx.tx
    .selectFrom('catalog.plannedChange')
    .selectAll()
    .orderBy('onDate', 'desc')
    .orderBy('atTime', 'desc')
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
    atTime: r.atTime?.slice(0, 5) ?? null,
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
    .where((eb) =>
      eb.or([
        eb('onDate', '<', localDate(ctx.now)),
        eb.and([
          eb('onDate', '=', localDate(ctx.now)),
          eb.or([eb('atTime', 'is', null), eb('atTime', '<=', localTime(ctx.now))]),
        ]),
      ]),
    )
    .orderBy('onDate')
    .orderBy(sql`at_time nulls first`)
    .orderBy('createdAt')
    .execute()
  for (const change of due) {
    await sql`savepoint planned_change`.execute(ctx.tx)
    let failure: string | null = null
    try {
      await apply(ctx, change.itemIds, change.changes as ItemChanges, change.byName)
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
