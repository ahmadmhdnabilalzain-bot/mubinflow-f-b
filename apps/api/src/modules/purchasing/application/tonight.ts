import type { TonightOrder } from '@mubinflow/contracts'
import { addDays, businessDay } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { getBranch } from '../../identity/index.ts'
import { coversByDay } from '../../ordering/index.ts'
import { guestsByDay } from '../../reservations/index.ts'
import { dailyUse, stockList } from '../../stock/index.ts'
import { expectedUse, orderWindow, planOrder, type Wanted } from '../domain/tonight.ts'
import { cheapestOffers, onOrderByIngredient } from './orders.ts'
import { listSuppliers } from './suppliers.ts'

const HISTORY_DAYS = 70
/** Without a supplier there is no notice period to go by. */
const NO_SUPPLIER = { leadDays: 1, deliveryDays: [] as number[], minOrderFils: 0 }

export async function tonight(ctx: Ctx): Promise<TonightOrder[]> {
  const today = businessDay(ctx.now, (await getBranch(ctx)).closingHour)
  const since = addDays(today, -HISTORY_DAYS)
  const use = await dailyUse(ctx, since)
  const items = (await stockList(ctx)).filter(
    (s) => s.status === 'active' && s.kind === 'bought' && (s.reorderQty !== null || use.has(s.id)),
  )
  if (items.length === 0) return []
  const offers = await cheapestOffers(
    ctx,
    items.map((i) => i.id),
  )
  const onOrder = await onOrderByIngredient(ctx)
  const suppliers = new Map((await listSuppliers(ctx)).map((s) => [s.id, s]))
  const covers = await coversByDay(ctx, since)
  // The furthest a delivery window can reach: two months of notice and two weeks between deliveries.
  const booked = await guestsByDay(ctx, since, addDays(today, 75))
  const groups = Map.groupBy(items, (i) => offers.get(i.id)?.[0]?.supplierId ?? '')
  const plans = [...groups].map(([supplierId, own]) => {
    const supplier = suppliers.get(supplierId) ?? null
    const terms = supplier ?? NO_SUPPLIER
    const window = orderWindow(today, terms.leadDays, terms.deliveryDays)
    const wanted = own.map((item): Wanted & { item: typeof item; packName: string } => {
      const price = offers.get(item.id)?.[0]
      const used = use.get(item.id)
      const history = {
        firstUsed: used?.firstUsed ?? null,
        usedOn: used?.usedOn ?? new Map<string, number>(),
        covers,
        booked,
      }
      const pack = price
        ? { name: price.packName, qty: price.packQty }
        : (item.packs[0] ?? {
            name: item.baseUnit === 'pc' ? 'pc' : item.baseUnit === 'g' ? 'kg' : 'L',
            qty: item.baseUnit === 'pc' ? 1_000 : 1_000_000,
          })
      return {
        item,
        ingredientId: item.id,
        // What a recall blocked is on the shelf but cannot be used.
        haveQty: item.onHandQty - item.blockedQty,
        onOrderQty: onOrder.get(item.id) ?? 0,
        keepQty: item.reorderQty ?? 0,
        shelfLifeDays: item.shelfLifeDays ?? null,
        packName: pack.name,
        packQty: pack.qty,
        priceFils: price?.priceFils ?? 0,
        days: window.days.map((day) => expectedUse(day, today, history)),
      }
    })
    const plan = planOrder(wanted, terms.minOrderFils)
    return {
      supplier,
      arrivesOn: window.arrivesOn,
      until: window.until,
      totalFils: plan.totalFils,
      shortOfMinimumFils: plan.lines.length ? plan.shortOfMinimumFils : 0,
      lines: plan.lines.map((l) => ({
        ingredientId: l.of.ingredientId,
        name: l.of.item.name,
        nameAr: l.of.item.nameAr,
        baseUnit: l.of.item.baseUnit,
        packName: l.of.packName,
        packQty: l.of.packQty,
        packs: l.packs,
        priceFils: l.of.priceFils,
        why: {
          usualQty: l.usualQty,
          extraQty: l.extraQty,
          extraGuests: l.extraGuests,
          keepQty: l.of.keepQty,
          haveQty: l.of.haveQty,
          onOrderQty: l.of.onOrderQty,
          weeks: l.weeks,
          toppedUpPacks: l.toppedUpPacks,
        },
      })),
    }
  })
  return plans.filter((p) => p.lines.length > 0)
}
