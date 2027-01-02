import type { BranchFreedom, BranchMenu } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { forbidden, invalid, notFound } from '../../../platform/errors.ts'
import { listBranches } from '../../identity/index.ts'
import { branchPrice, type Freedom, NONE, priceBand } from '../domain/branch.ts'
import { recordPrices } from './shared.ts'

export async function freedomOf(ctx: Ctx, branchId: string = ctx.branch): Promise<Freedom> {
  const row = await ctx.tx
    .selectFrom('catalog.branchFreedom')
    .select(['priceBandBp', 'mayHide'])
    .where('branchId', '=', branchId)
    .executeTakeFirst()
  return row ?? NONE
}

/** This branch's own prices and hidden dishes, as far as head office still allows them. */
export async function branchChanges(ctx: Ctx, branchId: string = ctx.branch) {
  const freedom = await freedomOf(ctx, branchId)
  const rows = await ctx.tx
    .selectFrom('catalog.branchItem')
    .select(['itemId', 'priceFils', 'hidden'])
    .where('branchId', '=', branchId)
    .execute()
  const asked = new Map(rows.map((row) => [row.itemId, row]))
  return {
    priceOf: (itemId: string, companyFils: number) =>
      branchPrice(companyFils, asked.get(itemId)?.priceFils ?? null, freedom),
    hides: (itemId: string) => freedom.mayHide && (asked.get(itemId)?.hidden ?? false),
  }
}

/** What this branch's guests pay for the dishes it has its own price for, before any offer. */
async function ownPrices(ctx: Ctx, branchId: string) {
  const own = await branchChanges(ctx, branchId)
  const rows = await ctx.tx
    .selectFrom('catalog.branchItem as b')
    .innerJoin('catalog.item as i', 'i.id', 'b.itemId')
    .select(['i.id', 'i.name', 'i.priceFils'])
    .where('b.branchId', '=', branchId)
    .execute()
  return new Map(
    rows.map((i) => [i.id, { name: i.name, fils: own.priceOf(i.id, i.priceFils), companyFils: i.priceFils }]),
  )
}

/** Writes into the price history what a change to the branch's own prices did. */
async function recordOwn(ctx: Ctx, branchId: string, before: Awaited<ReturnType<typeof ownPrices>>) {
  const after = await ownPrices(ctx, branchId)
  const changes = [...after].flatMap(([itemId, now]) => {
    const oldFils = before.get(itemId)?.fils ?? now.companyFils
    return oldFils === now.fils
      ? []
      : [{ itemId, itemName: now.name, oldFils, newFils: now.fils, where: { offer: null, branchId } }]
  })
  await recordPrices(ctx, 'edit', changes)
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
  const before = await ownPrices(ctx, input.branchId)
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
  await recordOwn(ctx, input.branchId, before)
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
  const before = await ownPrices(ctx, ctx.branch)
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
  await recordOwn(ctx, ctx.branch, before)
  await ctx.audit('catalog.branch_item_saved', {
    entity: 'item',
    entityId: itemId,
    details: { ...values },
  })
  await ctx.live('catalog')
  return { ok: true as const }
}
