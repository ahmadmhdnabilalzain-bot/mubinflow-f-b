import type { BranchFreedom, BranchMenu } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { forbidden, invalid, notFound } from '../../../platform/errors.ts'
import { listBranches } from '../../identity/index.ts'
import { branchPrice, type Freedom, NONE, priceBand } from '../domain/branch.ts'

export async function freedomOf(ctx: Ctx): Promise<Freedom> {
  const row = await ctx.tx
    .selectFrom('catalog.branchFreedom')
    .select(['priceBandBp', 'mayHide'])
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  return row ?? NONE
}

/** This branch's own prices and hidden dishes, as far as head office still allows them. */
export async function branchChanges(ctx: Ctx) {
  const freedom = await freedomOf(ctx)
  const rows = await ctx.tx
    .selectFrom('catalog.branchItem')
    .select(['itemId', 'priceFils', 'hidden'])
    .where('branchId', '=', ctx.branch)
    .execute()
  const asked = new Map(rows.map((row) => [row.itemId, row]))
  return {
    priceOf: (itemId: string, companyFils: number) =>
      branchPrice(companyFils, asked.get(itemId)?.priceFils ?? null, freedom),
    hides: (itemId: string) => freedom.mayHide && (asked.get(itemId)?.hidden ?? false),
  }
}

export async function freedoms(ctx: Ctx): Promise<BranchFreedom[]> {
  const rows = await ctx.tx
    .selectFrom('catalog.branchFreedom')
    .select(['branchId', 'priceBandBp', 'mayHide'])
    .execute()
  return (await listBranches(ctx)).map((branch) => ({
    branchId: branch.id,
    ...(rows.find((row) => row.branchId === branch.id) ?? NONE),
  }))
}

export async function saveFreedom(ctx: Ctx, input: BranchFreedom) {
  if (!(await listBranches(ctx)).some((branch) => branch.id === input.branchId)) throw notFound('Branch')
  const values = { priceBandBp: input.priceBandBp, mayHide: input.mayHide }
  await ctx.tx
    .insertInto('catalog.branchFreedom')
    .values({
      id: sql<string>`platform.stable_id(${ctx.companyId}::text, 'catalog.branch_freedom', ${input.branchId}::text)`,
      companyId: ctx.companyId,
      branchId: input.branchId,
      ...values,
    })
    .onConflict((c) => c.columns(['companyId', 'branchId']).doUpdateSet(values))
    .execute()
  await ctx.audit('catalog.branch_freedom_saved', { details: { ...input } })
  await ctx.live('catalog', { branchId: null })
  return { ok: true as const }
}

export async function branchMenu(ctx: Ctx): Promise<BranchMenu> {
  const freedom = await freedomOf(ctx)
  const items = await ctx.tx
    .selectFrom('catalog.item as i')
    .leftJoin('catalog.branchItem as b', (join) =>
      join.onRef('b.itemId', '=', 'i.id').on('b.branchId', '=', ctx.branch),
    )
    .select([
      'i.id',
      'i.name',
      'i.nameAr',
      'i.priceFils',
      'i.notInBranches',
      'b.priceFils as asked',
      'b.hidden',
    ])
    .where('i.status', '=', 'active')
    .where('i.soldBy', '<>', 'open')
    .orderBy('i.name')
    .execute()
  return {
    ...freedom,
    items: items
      // What head office does not sell here at all is not the branch's to change.
      .filter((item) => !item.notInBranches.includes(ctx.branch))
      .map((item) => ({
        id: item.id,
        name: item.name,
        nameAr: item.nameAr,
        companyPriceFils: item.priceFils,
        priceFils: branchPrice(item.priceFils, item.asked, freedom),
        ...priceBand(item.priceFils, freedom),
        hidden: freedom.mayHide && (item.hidden ?? false),
      })),
  }
}

export async function saveBranchItem(
  ctx: Ctx,
  itemId: string,
  input: { priceFils: number | null; hidden: boolean },
) {
  const freedom = await freedomOf(ctx)
  const item = await ctx.tx
    .selectFrom('catalog.item')
    .select(['priceFils', 'notInBranches'])
    .where('id', '=', itemId)
    .where('status', '=', 'active')
    .executeTakeFirst()
  if (!item || item.notInBranches.includes(ctx.branch)) throw notFound('Dish')
  if (input.hidden && !freedom.mayHide) throw forbidden('catalog.manage_prices')
  if (input.priceFils !== null && input.priceFils !== item.priceFils) {
    const { minFils, maxFils } = priceBand(item.priceFils, freedom)
    if (input.priceFils < minFils || input.priceFils > maxFils) {
      throw invalid('outside_branch_band', 'Head office does not allow this price here', { minFils, maxFils })
    }
  }
  // The company's own price is no price of the branch's: it then follows the company again.
  const values = {
    priceFils: input.priceFils === item.priceFils ? null : input.priceFils,
    hidden: input.hidden,
  }
  await ctx.tx
    .insertInto('catalog.branchItem')
    .values({
      id: sql<string>`platform.stable_id(${ctx.companyId}::text, 'catalog.branch_item', ${ctx.branch}::text, ${itemId}::text)`,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      itemId,
      ...values,
    })
    .onConflict((c) => c.columns(['companyId', 'branchId', 'itemId']).doUpdateSet(values))
    .execute()
  await ctx.audit('catalog.branch_item_saved', {
    entity: 'item',
    entityId: itemId,
    details: { ...values },
  })
  await ctx.live('catalog')
  return { ok: true as const }
}
