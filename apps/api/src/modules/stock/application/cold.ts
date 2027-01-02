import type { ColdReport, ColdUnit } from '@mubinflow/contracts'
import { costOf, formatAed, localDate, microToFils } from '@mubinflow/core'
import { COLD_DISCARD } from '@mubinflow/uae-rules'
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { blockedStock, type ColdUnitOut, coldUnitsOut } from '../../compliance/index.ts'
import { loadBook } from './book.ts'
import { ingredientIndex, listPlaces } from './ingredients.ts'

/** Which stock place each fridge or freezer is. */
const PLACES_KEY = 'stock.unit_places'
const UnitPlaces = z.record(z.string(), z.string())
const unitPlaces = (ctx: Ctx) => ctx.setting(PLACES_KEY, UnitPlaces, {})

/** What is in one unit that is too warm, most worth saving first. */
async function contents(ctx: Ctx, unit: ColdUnitOut, placeId: string | null): Promise<ColdUnit['items']> {
  let query = ctx.tx
    .selectFrom('stock.level as l')
    .leftJoin('stock.batch as b', 'b.id', 'l.batchId')
    .select(['l.ingredientId', 'l.batchId', 'l.qty', 'b.expiresOn'])
    .where('l.branchId', '=', ctx.branch)
    .where('l.qty', '<>', 0)
  if (placeId) query = query.where('l.placeId', '=', placeId)
  const levels = await query.execute()
  if (levels.length === 0) return []
  const ingredients = await ingredientIndex(ctx, [...new Set(levels.map((l) => l.ingredientId))])
  const storage = unit.kind === 'freezer' ? 'frozen' : 'chilled'
  // A unit whose place is not said holds, for all we know, anything stored that way.
  const inside = ingredients.filter((i) => placeId || i.storage === storage)
  const blocked = await blockedStock(ctx)
  const book = ctx.can('stock.view_cost') ? await loadBook(ctx) : null
  const today = localDate(ctx.now)
  const levelsOf = Map.groupBy(levels, (l) => l.ingredientId)
  return inside
    .flatMap((ingredient) => {
      // Blocked goods are not to be saved: they are not to be used anyway.
      const rows = (levelsOf.get(ingredient.id) ?? []).filter((r) => !r.batchId || !blocked.has(r.batchId))
      const qty = rows.reduce((sum, r) => sum + r.qty, 0)
      if (qty <= 0) return []
      const dates = rows.flatMap((r) => (r.qty > 0 && r.expiresOn ? [r.expiresOn] : [])).sort()
      const cost = book?.unit(ingredient.id)
      return [
        {
          ingredientId: ingredient.id,
          name: ingredient.name,
          nameAr: ingredient.nameAr,
          baseUnit: ingredient.baseUnit,
          qty,
          valueFils: cost && cost.missing.length === 0 ? microToFils(costOf(qty, cost.cost)) : null,
          expiresOn: dates[0] ?? null,
          expired: dates[0] !== undefined && dates[0] < today,
        },
      ]
    })
    .sort(
      // Out of date goes last: moving it saves nothing. Then the dearest, then the soonest to expire.
      (a, b) =>
        Number(a.expired) - Number(b.expired) ||
        (b.valueFils ?? 0) - (a.valueFils ?? 0) ||
        (a.expiresOn ?? '9').localeCompare(b.expiresOn ?? '9'),
    )
}

async function describe(ctx: Ctx, unit: ColdUnitOut, placeId: string | null): Promise<ColdUnit> {
  const items = await contents(ctx, unit, placeId)
  // The law's four hours are about chilled food above its limit. It gives none for a freezer.
  const throwOutAt =
    unit.kind === 'fridge' && unit.tempTenthC > COLD_DISCARD.aboveTenthC
      ? new Date(Date.parse(unit.warmSince) + COLD_DISCARD.minutes * 60_000).toISOString()
      : null
  return {
    ...unit,
    placeId,
    throwOutAt,
    items,
    valueFils: ctx.can('stock.view_cost')
      ? items.reduce((sum, i) => sum + (i.expired ? 0 : (i.valueFils ?? 0)), 0)
      : null,
  }
}

export async function coldReport(ctx: Ctx): Promise<ColdReport> {
  const places = await unitPlaces(ctx)
  const known = await listPlaces(ctx)
  const units: ColdUnit[] = []
  for (const unit of await coldUnitsOut(ctx)) {
    const said = places[unit.equipmentId]
    units.push(await describe(ctx, unit, known.some((p) => p.id === said) ? (said as string) : null))
  }
  return { units, places: known }
}

export async function setUnitPlace(ctx: Ctx, equipmentId: string, placeId: string | null) {
  if (placeId && !(await listPlaces(ctx)).some((p) => p.id === placeId)) throw notFound('Storage place')
  await ctx.lock(`${PLACES_KEY}:${ctx.branch}`)
  const all = await unitPlaces(ctx)
  if (placeId) all[equipmentId] = placeId
  else delete all[equipmentId]
  await ctx.saveSetting(PLACES_KEY, all, ctx.branch)
  await ctx.audit('stock.unit_place_saved', {
    entity: 'equipment',
    entityId: equipmentId,
    details: { placeId },
  })
  await ctx.live('stock')
}

/** Tells those who see costs what the failed reading puts at risk. Once for each warm spell. */
export async function alertColdRisk(ctx: Ctx, equipmentId: string): Promise<void> {
  const unit = (await coldUnitsOut(ctx)).find((u) => u.equipmentId === equipmentId)
  if (!unit) return
  const placeId = (await unitPlaces(ctx))[equipmentId] ?? null
  const items = await contents(ctx, unit, placeId)
  const worth = items.reduce((sum, i) => sum + (i.expired ? 0 : (i.valueFils ?? 0)), 0)
  if (worth <= 0) return
  await ctx.notify({
    kind: 'stock.cold_risk',
    severity: 'critical',
    params: { unit: unit.name, amount: formatAed(worth) },
    link: '/stock/cold',
    permission: 'stock.view_cost',
    branchId: ctx.branch,
    dedupeKey: `stock.cold_risk:${equipmentId}:${unit.warmSince}`,
  })
}
