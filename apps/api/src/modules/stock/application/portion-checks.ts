/** Spot weighing at the pass, and what it says by cook and by dish. */
import type { PortionCheckChoices, PortionCheckInput, PortionReport } from '@mubinflow/contracts'
import { addDays, costOf, microToFils } from '@mubinflow/core'
import { sql } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { itemIndex } from '../../catalog/index.ts'
import { listUsers } from '../../identity/index.ts'
import { tally } from '../domain/portion-checks.ts'
import { usableQuantities } from '../domain/recipes.ts'
import { loadBook } from './book.ts'
import { today } from './movements.ts'
import { bookInUse } from './substitutes.ts'

const REPORT_DAYS = 28

/** Dishes with something weighable on the plate, and who may have cooked it. */
export async function portionChoices(ctx: Ctx): Promise<PortionCheckChoices> {
  const book = await bookInUse(ctx, await loadBook(ctx, undefined, { prices: false }))
  const dishes = (await itemIndex(ctx))
    .filter((i) => i.status === 'active' && i.soldBy === 'portion')
    .flatMap((item) => {
      const plate = usableQuantities(book, { menuItemId: item.id, qty: 1_000, options: [] })
      const ingredients = [...(plate ?? [])].flatMap(([ingredientId, qty]) => {
        const facts = book.ingredients.get(ingredientId)
        return facts && facts.baseUnit === 'g' && !facts.packaging
          ? { ingredientId, name: facts.name, nameAr: facts.nameAr, qty }
          : []
      })
      return ingredients.length
        ? { menuItemId: item.id, name: item.name, nameAr: item.nameAr, ingredients }
        : []
    })
  const cooks = (await listUsers(ctx))
    .filter(
      (u) =>
        u.status === 'active' &&
        u.roles.some(
          (r) => r.builtinRole === 'kitchen' && (r.branchId === null || r.branchId === ctx.branch),
        ),
    )
    .map((u) => ({ id: u.id, name: u.name }))
  return { dishes, cooks }
}

export async function recordPortionCheck(ctx: Ctx, input: z.output<typeof PortionCheckInput>) {
  const { dishes, cooks } = await portionChoices(ctx)
  // What the recipe says is read here, never taken from the screen.
  const expected = dishes
    .find((d) => d.menuItemId === input.menuItemId)
    ?.ingredients.find((i) => i.ingredientId === input.ingredientId)
  if (!expected) throw invalid('not_on_the_plate', 'That dish does not hold this ingredient')
  const cook = cooks.find((c) => c.id === input.cookId)
  await ctx.tx
    .insertInto('stock.portionCheck')
    .values({
      id: input.id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      at: ctx.now.toISOString(),
      businessDay: await today(ctx),
      menuItemId: input.menuItemId,
      ingredientId: input.ingredientId,
      expectedQty: expected.qty,
      weighedQty: input.weighedQty,
      cookId: cook?.id ?? null,
      cookName: cook?.name ?? null,
      checkedByName: ctx.actor.name,
    })
    .onConflict((c) => c.doNothing())
    .execute()
  await ctx.live('stock')
  return { overQty: input.weighedQty - expected.qty }
}

/** The last four weeks of weighing, with what the difference costs over the plates sold. */
export async function portionReport(ctx: Ctx): Promise<PortionReport> {
  const since = addDays(await today(ctx), -REPORT_DAYS)
  const rows = await ctx.tx
    .selectFrom('stock.portionCheck')
    .select(['menuItemId', 'ingredientId', 'expectedQty', 'weighedQty', 'cookId', 'cookName'])
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '>', since)
    .execute()
  if (rows.length === 0) return { cooks: [], dishes: [] }
  const book = await loadBook(ctx)
  const items = new Map((await itemIndex(ctx)).map((i) => [i.id, i]))
  const sold = await sql<{ menuItemId: string; qty: string }>`
    select menu_item_id, sum(qty) as qty from stock.sale_line
    where branch_id = ${ctx.branch} and business_day > ${since} and menu_item_id is not null
    group by menu_item_id`.execute(ctx.tx)
  const platesOf = new Map(sold.rows.map((r) => [r.menuItemId, Number(r.qty) / 1_000]))

  const cooks = [
    ...Map.groupBy(
      rows.filter((r) => r.cookId),
      (r) => r.cookId as string,
    ),
  ]
    .map(([cookId, own]) => ({ cookId, name: own[0]?.cookName ?? '', ...tally(own) }))
    .toSorted((a, b) => b.overBp - a.overBp)
  const dishes = [...Map.groupBy(rows, (r) => `${r.menuItemId}:${r.ingredientId}`).values()]
    .map((own) => {
      const { menuItemId, ingredientId } = own[0] as (typeof rows)[number]
      const figures = tally(own)
      const plates = platesOf.get(menuItemId) ?? 0
      const extraEach = Math.round(figures.extraQty / figures.checks)
      const unit = book.unit(ingredientId).cost
      const ingredient = book.ingredients.get(ingredientId)
      const item = items.get(menuItemId)
      return {
        menuItemId,
        ingredientId,
        dish: item?.name ?? '',
        dishAr: item?.nameAr ?? null,
        ingredient: ingredient?.name ?? '',
        ingredientAr: ingredient?.nameAr ?? null,
        ...figures,
        plates: Math.round(plates),
        /** What the average difference cost over every plate sold: an estimate from the plates weighed. */
        costFils: Math.sign(extraEach) * microToFils(costOf(Math.round(Math.abs(extraEach) * plates), unit)),
      }
    })
    .toSorted((a, b) => b.costFils - a.costFils || b.overBp - a.overBp)
  return { cooks, dishes }
}
