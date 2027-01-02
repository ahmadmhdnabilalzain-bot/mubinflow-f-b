import type { CalorieMethod, IndexedItem, ItemType } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { recipeMarks } from '../../../platform/recipe-marks.ts'
import { stockAllergens } from './stock-allergens.ts'

/** Every menu item with its sections and options, also those no longer sold, so old records keep their names. */
export async function itemIndex(ctx: Ctx): Promise<IndexedItem[]> {
  const { tx } = ctx
  const swapped = await stockAllergens(ctx)
  const items = await tx
    .selectFrom('catalog.item')
    .select([
      'id',
      'brandId',
      'name',
      'nameAr',
      'type',
      'soldBy',
      'priceFils',
      'status',
      'allergens',
      'containsAlcohol',
    ])
    .orderBy('name')
    .execute()
  const sections = await tx
    .selectFrom('catalog.sectionItem as i')
    .innerJoin('catalog.section as s', 's.id', 'i.sectionId')
    .select(['i.itemId', 's.name'])
    .orderBy('s.position')
    .execute()
  const options = await tx
    .selectFrom('catalog.itemOptionGroup as l')
    .innerJoin('catalog.optionGroup as g', 'g.id', 'l.groupId')
    .innerJoin('catalog.option as o', 'o.groupId', 'g.id')
    .select(['l.itemId', 'o.id', 'g.name as groupName', 'o.name', 'o.nameAr', 'o.priceFils'])
    .orderBy('l.position')
    .orderBy('o.position')
    .execute()
  const namesOf = Map.groupBy(sections, (s) => s.itemId)
  const optionsOf = Map.groupBy(options, (o) => o.itemId)
  return items.map((item) => ({
    ...item,
    type: item.type as ItemType,
    soldBy: item.soldBy as IndexedItem['soldBy'],
    status: item.status as IndexedItem['status'],
    allergens: [...new Set([...item.allergens, ...(swapped.get(item.id) ?? [])])] as IndexedItem['allergens'],
    sectionNames: [...new Set((namesOf.get(item.id) ?? []).map((s) => s.name))],
    options: (optionsOf.get(item.id) ?? []).map(({ itemId: _, ...option }) => option),
  }))
}

/** The item on sale with this barcode, or with this number on the scale. */
export async function itemByBarcode(ctx: Ctx, code: string): Promise<{ id: string; soldBy: string } | null> {
  const found = await ctx.tx
    .selectFrom('catalog.item')
    .select(['id', 'soldBy'])
    .where('barcode', '=', code)
    .where('status', '=', 'active')
    .executeTakeFirst()
  return found ?? null
}

export async function barcodeOfItem(ctx: Ctx, itemId: string): Promise<string | null> {
  const found = await ctx.tx
    .selectFrom('catalog.item')
    .select('barcode')
    .where('id', '=', itemId)
    .executeTakeFirst()
  return found?.barcode ?? null
}

/** Which of these items are alcoholic or made with alcohol. */
export async function alcoholicItems(ctx: Ctx, ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set()
  const found = await ctx.tx
    .selectFrom('catalog.item')
    .select('id')
    .where('id', 'in', ids)
    .where((eb) => eb.or([eb('containsAlcohol', '=', true), eb('type', '=', 'alcohol')]))
    .execute()
  const recipes = (await recipeMarks(ctx)).items
  return new Set([...found.map((i) => i.id), ...ids.filter((id) => recipes.get(id)?.alcohol)])
}

/** How each dish's calories were worked out, where somebody said: the proof an inspector asks about. */
export async function calorieMethods(ctx: Ctx): Promise<Map<string, CalorieMethod>> {
  const rows = await ctx.tx
    .selectFrom('catalog.item')
    .select(['id', 'calorieMethod'])
    .where('calorieMethod', 'is not', null)
    .execute()
  return new Map(rows.map((r) => [r.id, r.calorieMethod as CalorieMethod]))
}
