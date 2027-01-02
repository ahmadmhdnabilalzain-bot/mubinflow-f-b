/**
 * Using something else when an ingredient runs out. While one is in use in a branch, its dishes are cooked, costed and
 * taken from stock with it, and carry its allergens on every screen that sells them.
 */
import type { Allergen, Substitute, SubstituteInput } from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { itemIndex, setStockAllergens } from '../../catalog/index.ts'
import { listBranches } from '../../identity/index.ts'
import { allIngredients } from '../domain/recipes.ts'
import { type InUse, substituted } from '../domain/substitutes.ts'
import { type LoadedBook, loadBook } from './book.ts'
import { levelsChanged } from './portions.ts'

const rules = (ctx: Ctx) => ctx.tx.selectFrom('stock.substitute').selectAll()

async function inUseHere(ctx: Ctx): Promise<InUse[]> {
  if (!ctx.branchId) return []
  const rows = await ctx.tx
    .selectFrom('stock.substitution as s')
    .innerJoin('stock.substitute as r', 'r.id', 's.substituteRuleId')
    .select(['r.ingredientId', 'r.substituteId', 'r.ratioBp', 'r.targets'])
    .where('s.branchId', '=', ctx.branchId)
    .where('s.endedAt', 'is', null)
    .orderBy('s.startedAt')
    .execute()
  return rows.map((r) => ({
    from: r.ingredientId,
    to: r.substituteId,
    ratioBp: r.ratioBp,
    targets: r.targets,
  }))
}

/** The book as this branch cooks today. */
export async function bookInUse(ctx: Ctx, loaded?: LoadedBook): Promise<LoadedBook> {
  return substituted(loaded ?? (await loadBook(ctx)), await inUseHere(ctx))
}

/** For each dish that changes with these stand-ins, every allergen of what it is then made of. */
function changedDishes(
  book: LoadedBook,
  inUse: readonly InUse[],
  items: Awaited<ReturnType<typeof itemIndex>>,
): Map<string, Allergen[]> {
  const swapped = substituted(book, inUse)
  const standIns = new Set(inUse.map((s) => s.to))
  const out = new Map<string, Allergen[]>()
  for (const item of items) {
    const lines = [
      ...(swapped.recipe('item', item.id)?.lines ?? []),
      // An extra with a stand-in in it: whoever may order it is warned on the dish.
      ...item.options.flatMap((o) => swapped.recipe('option', o.id)?.lines ?? []),
    ]
    const found = [...allIngredients(swapped, lines)]
    const usual = new Set(
      allIngredients(book, [
        ...(book.recipe('item', item.id)?.lines ?? []),
        ...item.options.flatMap((o) => book.recipe('option', o.id)?.lines ?? []),
      ]),
    )
    if (!found.some((id) => standIns.has(id) && !usual.has(id))) continue
    const allergens = found.flatMap((id) => (book.ingredients.get(id)?.allergens ?? []) as Allergen[])
    out.set(item.id, [...new Set(allergens)].sort())
  }
  return out
}

/** Tells the menu and the orders what the dishes of this branch now contain. */
export async function refreshSubstituteAllergens(ctx: Ctx): Promise<void> {
  const inUse = await inUseHere(ctx)
  const added = inUse.length
    ? changedDishes(await loadBook(ctx), inUse, await itemIndex(ctx))
    : new Map<string, Allergen[]>()
  await setStockAllergens(ctx, added)
  await levelsChanged(ctx, [])
  await ctx.emit('stock.substitutes_changed', {
    added: [...added].map(([menuItemId, allergens]) => ({ menuItemId, allergens })),
  })
  await ctx.live('stock')
}

/** After a recipe or an ingredient changed: every branch that is using a stand-in is worked out again. */
export async function refreshAllSubstituteAllergens(ctx: Ctx): Promise<void> {
  const using = new Set(
    (
      await ctx.tx.selectFrom('stock.substitution').select('branchId').where('endedAt', 'is', null).execute()
    ).map((r) => r.branchId),
  )
  if (using.size === 0) return
  for (const branch of await listBranches(ctx)) {
    if (using.has(branch.id)) await refreshSubstituteAllergens(ctx.inBranch(branch.id))
  }
}

export async function listSubstitutes(ctx: Ctx): Promise<Substitute[]> {
  const rows = await rules(ctx).where('archived', '=', false).execute()
  if (rows.length === 0) return []
  const book = await loadBook(ctx)
  const items = await itemIndex(ctx)
  const active = await ctx.tx
    .selectFrom('stock.substitution')
    .select(['substituteRuleId', 'startedAt', 'startedByName'])
    .where('branchId', '=', ctx.branch)
    .where('endedAt', 'is', null)
    .execute()
  const named = (id: string) => {
    const i = book.ingredients.get(id)
    return {
      id,
      name: i?.name ?? '',
      nameAr: i?.nameAr ?? null,
      allergens: (i?.allergens ?? []) as Allergen[],
    }
  }
  return rows
    .map((r) => {
      const use = { from: r.ingredientId, to: r.substituteId, ratioBp: r.ratioBp, targets: r.targets }
      const now = active.find((a) => a.substituteRuleId === r.id)
      return {
        id: r.id,
        ingredient: named(r.ingredientId),
        substitute: named(r.substituteId),
        ratioBp: r.ratioBp,
        targets: r.targets,
        note: r.note,
        activeSince: now?.startedAt ?? null,
        startedBy: now?.startedByName ?? null,
        dishes: [...changedDishes(book, [use], items)].map(([menuItemId, allergens]) => {
          const item = items.find((i) => i.id === menuItemId)
          return {
            menuItemId,
            name: item?.name ?? '',
            nameAr: item?.nameAr ?? null,
            // What the menu does not already say.
            adds: allergens.filter((a) => !item?.allergens.includes(a)),
          }
        }),
      }
    })
    .sort((a, b) => a.ingredient.name.localeCompare(b.ingredient.name))
}

export async function saveSubstitute(ctx: Ctx, id: string, input: z.output<typeof SubstituteInput>) {
  await ctx.lock('stock.recipes')
  const book = await loadBook(ctx)
  const from = book.ingredients.get(input.ingredientId)
  const to = book.ingredients.get(input.substituteId)
  if (!from || !to) throw notFound('Ingredient')
  if (from.id === to.id) throw invalid('substitute_same', 'Choose two different ingredients')
  if (from.baseUnit !== to.baseUnit) {
    throw invalid('substitute_measure', 'Both have to be measured the same way')
  }
  const values = {
    ingredientId: from.id,
    substituteId: to.id,
    ratioBp: input.ratioBp,
    targets: input.targets,
    note: input.note ?? null,
    archived: input.archived,
  }
  await ctx.tx
    .insertInto('stock.substitute')
    .values({ id, companyId: ctx.companyId, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  await ctx.audit('stock.substitute_saved', { entity: 'substitute', entityId: id, details: values })
  await refreshAllSubstituteAllergens(ctx)
  await ctx.live('stock', { branchId: null })
  return { ok: true as const }
}

export async function startSubstitute(ctx: Ctx, ruleId: string) {
  await ctx.lock(`stock.substitution:${ctx.branch}`)
  const rule = await rules(ctx).where('id', '=', ruleId).where('archived', '=', false).executeTakeFirst()
  if (!rule) throw notFound('Substitute')
  const other = (await inUseHere(ctx)).find((s) => s.from === rule.ingredientId)
  if (other) throw conflict('substitute_in_use', 'Something already stands in for it here')
  await ctx.tx
    .insertInto('stock.substitution')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      substituteRuleId: ruleId,
      startedAt: ctx.now.toISOString(),
      startedByName: ctx.actor.name,
    })
    .execute()
  await ctx.audit('stock.substitute_started', { entity: 'substitute', entityId: ruleId })
  await refreshSubstituteAllergens(ctx)
  return { ok: true as const }
}

export async function stopSubstitute(ctx: Ctx, ruleId: string) {
  await ctx.lock(`stock.substitution:${ctx.branch}`)
  await ctx.tx
    .updateTable('stock.substitution')
    .set({ endedAt: ctx.now.toISOString() })
    .where('branchId', '=', ctx.branch)
    .where('substituteRuleId', '=', ruleId)
    .where('endedAt', 'is', null)
    .execute()
  await ctx.audit('stock.substitute_stopped', { entity: 'substitute', entityId: ruleId })
  await refreshSubstituteAllergens(ctx)
  return { ok: true as const }
}
