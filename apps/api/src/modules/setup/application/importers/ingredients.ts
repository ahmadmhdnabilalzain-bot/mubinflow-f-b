import { type Ingredient, IngredientCategory, StockImportRow } from '@mubinflow/contracts'
import {
  type ImportedIngredient,
  importRows,
  ingredientIndex,
  saveIngredient,
  saveLevel,
  takeBackOpening,
  usedInRecipes,
} from '../../../stock/index.ts'
import { plain, readNumber, readUnit, same } from '../../domain/parse.ts'
import { bad, eachRow, type Importer, onceEach, type Written } from './types.ts'

const NUMBERS = ['openingQty', 'openingPrice', 'reorderLevel', 'usablePercent'] as const

export const ingredientImporter: Importer = {
  permission: 'stock.manage',

  async run(ctx, input) {
    const written: Written[] = []
    const once = onceEach('name')
    const rows = await eachRow(
      ctx,
      input,
      (c) => c.name ?? '',
      async (cells) => {
        const name = plain(cells.name)
        if (!name) throw bad('name', 'needed')
        once(same(name))
        const unit = readUnit(cells.unit)
        if (!unit) throw bad('unit', plain(cells.unit) ? 'unknown_value' : 'needed')
        const numbers = Object.fromEntries(
          NUMBERS.flatMap((key) => {
            const value = readNumber(cells[key])
            if (value === undefined) return []
            if (Number.isNaN(value) || value < 0) throw bad(key, 'not_a_number')
            return [[key, value]]
          }),
        )
        const typed = plain(cells.category)
          .toLowerCase()
          .replace(/[\s&]+/g, '_')
        const category = IngredientCategory.safeParse(typed)
        if (typed && !category.success) throw bad('category', 'unknown_value')
        const row = StockImportRow.parse({
          name,
          nameAr: plain(cells.nameAr) || null,
          unit,
          ...(category.success ? { category: category.data } : {}),
          ...numbers,
        })
        let about: ImportedIngredient | undefined
        await importRows(ctx, [row], async (done) => {
          about = done
        })
        if (!about) throw bad(null, 'not_valid')
        written.push({
          what: 'ingredient',
          recordId: about.id,
          name,
          action: about.before ? 'updated' : 'created',
          data: { before: about.before, levelBefore: about.levelBefore, opened: about.opened },
        })
        return about.before ? 'update' : 'create'
      },
    )
    return { rows, written }
  },

  async undo(ctx, change) {
    const data = change.data as Pick<ImportedIngredient, 'before' | 'levelBefore' | 'opened'>
    if (data.opened && !(await takeBackOpening(ctx, change.recordId, data.opened))) return 'used'
    const [now] = await ingredientIndex(ctx, [change.recordId])
    if (!now) return 'removed'
    await saveLevel(ctx, change.recordId, { reorderQty: data.levelBefore, leadDays: 2 })
    if (data.before) {
      await saveIngredient(ctx, change.recordId, data.before as Ingredient)
      return 'restored'
    }
    if (await usedInRecipes(ctx, change.recordId)) return 'used'
    await saveIngredient(ctx, change.recordId, { ...now, status: 'archived' })
    return 'removed'
  },
}
