import { ItemInput, MenuInput } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { listBrands } from '../../identity/index.ts'
import { createItem } from './items.ts'
import { createMenu, createSection, publishMenu } from './menus.ts'
import { lockMenus } from './shared.ts'

export interface HouseItem {
  /** Found again by this, however it was renamed since. */
  sku: string
  name: string
  nameAr: string
}

/**
 * Dishes another module sells at a price given at the moment, such as a cover charge. Made once, on a menu of their
 * own for the till and the waiters only, so guests' phones never show them. Safe to call again. Returns their ids.
 */
export async function ensureHouseItems(
  ctx: Ctx,
  menu: { name: string; nameAr: string },
  wanted: readonly HouseItem[],
): Promise<Record<string, string>> {
  await lockMenus(ctx)
  const found = await ctx.tx
    .selectFrom('catalog.item')
    .select(['id', 'sku'])
    .where('companyId', '=', ctx.companyId)
    .where(
      'sku',
      'in',
      wanted.map((w) => w.sku),
    )
    .where('status', '=', 'active')
    .execute()
  const ids: Record<string, string> = Object.fromEntries(found.map((f) => [f.sku as string, f.id]))
  const missing = wanted.filter((w) => !ids[w.sku])
  const [brand] = await listBrands(ctx)
  if (missing.length === 0 || !brand) return ids
  const { id: menuId } = await createMenu(
    ctx,
    MenuInput.parse({
      brandId: brand.id,
      ...menu,
      channels: ['counter', 'waiter'],
      branchIds: null,
      schedule: null,
    }),
  )
  const { id: sectionId } = await createSection(ctx, menuId, menu)
  for (const item of missing) {
    const { id } = await createItem(
      ctx,
      ItemInput.parse({
        brandId: brand.id,
        name: item.name,
        nameAr: item.nameAr,
        type: 'service',
        soldBy: 'open',
        priceFils: 0,
        vatCategory: 'S',
        prepArea: 'none',
        picture: null,
        allergens: [],
        allergensConfirmed: true,
        diets: [],
        tags: [],
        containsAlcohol: false,
        containsPork: false,
        minAge: null,
        calories: null,
        prepMinutes: null,
        barcode: null,
        sku: item.sku,
        notInBranches: [],
        groupIds: [],
        comboSteps: [],
        sectionId,
      }),
    )
    ids[item.sku] = id
  }
  await publishMenu(ctx, menuId)
  return ids
}
