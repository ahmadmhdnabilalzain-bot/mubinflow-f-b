import type { Order, OrderLine } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { itemIndex } from '../../catalog/index.ts'
import { getBranch, listBrands } from '../../identity/index.ts'
import { orderView } from '../../ordering/index.ts'
import { updateCups } from './cafe.ts'
import { updateBag } from './packing.ts'
import { CAFE, CLOUD_KITCHEN } from './venue.ts'

export const optionText = (line: OrderLine) => line.options.map((o) => o.name).join(' · ')
export const optionTextAr = (line: OrderLine) => line.options.map((o) => o.nameAr || o.name).join(' · ')

/** What was sent to the kitchen or cancelled shows up on cup labels and packing bags of the venues that use them. */
export async function onOrderChanged(ctx: Ctx, orderId: string): Promise<void> {
  if (!ctx.branchId) return
  const branch = await getBranch(ctx)
  const cafe = branch.venueTypes.some((t) => (CAFE as readonly string[]).includes(t))
  const cloud = branch.venueTypes.some((t) => (CLOUD_KITCHEN as readonly string[]).includes(t))
  if (!cafe && !cloud) return
  await ctx.lock(`segments.order:${orderId}`)
  const order: Order = await orderView(ctx, orderId)
  if (cafe) await updateCups(ctx, order)
  if (cloud) {
    const brandOf = new Map((await itemIndex(ctx)).map((i) => [i.id, i.brandId]))
    const brands = new Map((await listBrands(ctx)).map((b) => [b.id, b.name]))
    await updateBag(ctx, order, (menuItemId) => brands.get(brandOf.get(menuItemId) ?? '') ?? null)
  }
}
