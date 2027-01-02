import type { Allergen, Channel, CookLanguage, RecipeCard } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { menuPictures } from '../../catalog/index.ts'
import { plateGuide, recipeAsOrdered } from '../../stock/index.ts'
import { type LineRow, optionsOf, partsOf } from './state.ts'

/** The card of one dish on a ticket: a set menu is made dish by dish, so each of its dishes has its own. */
export async function recipeCard(
  ctx: Ctx,
  ticketLineId: string,
  language?: CookLanguage,
): Promise<RecipeCard> {
  const dish = await ctx.tx
    .selectFrom('ordering.ticketLine')
    .select(['lineId', 'name', 'nameAr', 'setName'])
    .where('id', '=', ticketLineId)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!dish) throw notFound('Dish')
  const line = (await ctx.tx
    .selectFrom('ordering.orderLine as l')
    .innerJoin('ordering.guestOrder as o', 'o.id', 'l.orderId')
    .selectAll('l')
    .select('o.channel')
    .where('l.id', '=', dish.lineId)
    .executeTakeFirstOrThrow()) as unknown as LineRow & { channel: Channel }
  const part = dish.setName ? partsOf(line).find((p) => p.name === dish.name) : undefined
  const menuItemId = part?.menuItemId ?? line.menuItemId
  const options = [...optionsOf(line), ...(part?.options ?? [])]
  const byWeight = line.soldBy === 'weight'
  const qty = byWeight ? line.qty : 1_000
  const recipe = await recipeAsOrdered(ctx, {
    menuItemId,
    qty,
    byWeight,
    channel: line.channel,
    options: options.flatMap((o) => (o.optionId ? [{ optionId: o.optionId, qty: o.qty }] : [])),
  })
  const [picture] = await menuPictures(ctx, [menuItemId])
  const plate = menuItemId
    ? await plateGuide(ctx, menuItemId, recipe.method, language)
    : { photoIds: [], steps: [], stepsLanguage: null }
  return {
    name: dish.name,
    nameAr: dish.nameAr,
    pictureFileId: picture?.fileId ?? null,
    prepMinutes: (part ? part.prepMinutes : line.prepMinutes) ?? null,
    soldBy: line.soldBy as RecipeCard['soldBy'],
    qty,
    options: options.map(({ name, nameAr, qty: n }) => ({ name, nameAr, qty: n })),
    leaveOut: line.leaveOut,
    note: line.note,
    allergens: line.allergens as Allergen[],
    ingredients: recipe.ingredients,
    platePhotoIds: plate.photoIds,
    stepsLanguage: plate.stepsLanguage,
    steps: plate.steps,
  }
}
