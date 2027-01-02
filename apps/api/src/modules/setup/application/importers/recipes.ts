import { type ImportRowResult, type RecipeDetail, RecipeInput } from '@mubinflow/contracts'
import { baseUnitOf, toMilli } from '@mubinflow/core'
import { sql } from 'kysely'
import { itemIndex } from '../../../catalog/index.ts'
import { getRecipe, ingredientIndex, saveRecipe } from '../../../stock/index.ts'
import { plain, readNumber, readUnit, same } from '../../domain/parse.ts'
import { type Cells, type Importer, type Problem, problemsOf, type Written } from './types.ts'

/**
 * One row is one ingredient of one dish. A dish goes in only when every row of it can be read: half a recipe would
 * cost the dish too cheaply and nobody would notice.
 */
export const recipeImporter: Importer = {
  permission: 'stock.recipes',

  async run(ctx, input) {
    const dishes = (await itemIndex(ctx)).filter((i) => i.status === 'active')
    const dishNamed = new Map(
      dishes.flatMap((d) => [d.name, d.nameAr].flatMap((n) => (n ? [[same(n), d] as const] : []))),
    )
    const ingredients = new Map(
      (await ingredientIndex(ctx))
        .filter((i) => i.status === 'active')
        .flatMap((i) => [i.name, i.nameAr].flatMap((n) => (n ? [[same(n), i] as const] : []))),
    )

    const read = (cells: Cells) => {
      const problems: Problem[] = []
      const dish = dishNamed.get(same(plain(cells.dish)))
      if (!dish) problems.push({ field: 'dish', code: plain(cells.dish) ? 'dish_unknown' : 'needed' })
      const ingredient = ingredients.get(same(plain(cells.ingredient)))
      if (!ingredient) {
        problems.push({
          field: 'ingredient',
          code: plain(cells.ingredient) ? 'ingredient_unknown' : 'needed',
        })
      }
      const quantity = readNumber(cells.quantity)
      if (quantity === undefined) problems.push({ field: 'quantity', code: 'needed' })
      else if (!(quantity > 0)) problems.push({ field: 'quantity', code: 'not_a_number' })
      const unit = readUnit(cells.unit)
      if (!unit) problems.push({ field: 'unit', code: plain(cells.unit) ? 'unknown_value' : 'needed' })
      if (ingredient && unit && baseUnitOf(unit) !== ingredient.baseUnit) {
        problems.push({ field: 'unit', code: 'unit_mismatch' })
      }
      const line =
        !problems.length && ingredient && unit && quantity
          ? { ingredientId: ingredient.id, qty: toMilli(quantity, unit), mode: 'add' as const, channels: [] }
          : null
      return { dish, line, problems }
    }

    const parsed = input.rows.map(read)
    const results: ImportRowResult[] = input.rows.map((cells, i) => ({
      row: i + 1,
      name: `${plain(cells.dish)}: ${plain(cells.ingredient)}`,
      action: 'skip',
      problems: parsed[i]?.problems ?? [],
    }))
    const written: Written[] = []
    const byDish = Map.groupBy(
      parsed.map((p, index) => ({ ...p, index })).filter((p) => p.dish),
      (p) => p.dish?.id as string,
    )
    for (const [dishId, rows] of byDish) {
      const results_ = rows.map((r) => results[r.index] as ImportRowResult)
      if (rows.some((r) => !r.line)) {
        for (const result of results_) {
          if (result.problems.length === 0) result.problems = [{ field: 'dish', code: 'dish_has_problems' }]
        }
        continue
      }
      const dish = rows[0]?.dish
      await sql`savepoint setup_row`.execute(ctx.tx)
      try {
        const before = await getRecipe(ctx, 'item', dishId)
        const saved = await saveRecipe(
          ctx,
          'item',
          dishId,
          RecipeInput.parse({
            outputQty: dish?.soldBy === 'weight' ? 1_000_000 : 1_000,
            lines: rows.map((r) => r.line),
          }),
        )
        await sql`release savepoint setup_row`.execute(ctx.tx)
        written.push({
          what: 'recipe',
          recordId: dishId,
          name: dish?.name ?? '',
          action: before.version ? 'updated' : 'created',
          data: { before: before.version ? before : null, version: saved.version },
        })
        for (const result of results_) result.action = before.version ? 'update' : 'create'
      } catch (error) {
        const problems = problemsOf(error)
        await sql`rollback to savepoint setup_row`.execute(ctx.tx)
        for (const result of results_) result.problems = problems
      }
    }
    return { rows: results, written }
  },

  async undo(ctx, change) {
    const { before, version } = change.data as { before: RecipeDetail | null; version: number }
    const now = await getRecipe(ctx, 'item', change.recordId)
    // Somebody has worked on the recipe since: their work stays.
    if (now.version !== version) return 'changed'
    await saveRecipe(
      ctx,
      'item',
      change.recordId,
      RecipeInput.parse(
        before
          ? {
              outputQty: before.outputQty,
              scaleBp: before.scaleBp,
              method: before.method,
              lines: before.lines,
            }
          : { outputQty: now.outputQty, lines: [] },
      ),
    )
    return before ? 'restored' : 'removed'
  },
}
