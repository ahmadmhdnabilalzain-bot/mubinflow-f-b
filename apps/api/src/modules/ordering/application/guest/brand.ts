import type { Brand, Channel, GuestBrand } from '@mubinflow/contracts'
import type { Ctx } from '../../../../platform/context.ts'
import { itemIndex, sellableMenu } from '../../../catalog/index.ts'
import { listBrands } from '../../../identity/index.ts'

/**
 * The brand a guest is dealing with. A company can run several from one kitchen, so it is the one whose menu is on
 * sale here, or on a receipt the one whose dishes were bought. Outside every menu's hours it is the first.
 */
export async function guestBrand(
  ctx: Ctx,
  from: { channel: Channel } | { itemIds: readonly (string | null)[] },
): Promise<Brand | undefined> {
  const brands = await listBrands(ctx)
  if (brands.length < 2) return brands[0]
  let wanted: string | undefined
  if ('channel' in from) {
    wanted = (await sellableMenu(ctx, { channel: from.channel })).menus[0]?.brandId
  } else {
    const byItem = new Map((await itemIndex(ctx)).map((i) => [i.id, i.brandId]))
    wanted = from.itemIds.map((id) => (id ? byItem.get(id) : undefined)).find((id) => id !== undefined)
  }
  return brands.find((b) => b.id === wanted) ?? brands[0]
}

export const lookOf = (brand: Brand | undefined): GuestBrand => ({
  logoFileId: brand?.logoFileId ?? null,
  color: brand?.color ?? null,
})
