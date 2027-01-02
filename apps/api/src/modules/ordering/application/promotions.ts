import type { Channel } from '@mubinflow/contracts'
import { idTime } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { offerDiscountIds, offersFor, offersMayMatter, recordUses } from '../../catalog/index.ts'
import { onOrderChanged } from './shared.ts'
import { billable, hasPayments, loadState, lockOrder, resetSplit } from './state.ts'
import { splitIsBeingPaid } from './waiting-money.ts'

/**
 * Brings the offer discounts of an order in line with what is on it now: a second pizza makes one free, and
 * taking it off again takes the discount back. A discount a person gave on a dish leaves the offers off it.
 * Once money was taken nothing moves, and neither while somebody pays one part of a split: it would be undone under
 * them (fault 278). If that payment comes to nothing, partNotPaid brings the offers up to date.
 */
export async function applyPromotionDiscounts(ctx: Ctx, orderId: string): Promise<void> {
  // Every change to every order comes here: reading the whole order is left for when an offer could touch it.
  if (!(await offersMayMatter(ctx, orderId))) return
  const order = await lockOrder(ctx, orderId)
  if (order.status !== 'open' || order.practice) return
  const state = await loadState(ctx, order)
  if (hasPayments(state) || (await splitIsBeingPaid(ctx, state))) return
  const ours = await offerDiscountIds(ctx, orderId)
  const standing = state.discounts.filter((d) => !d.removedAt)
  const byHand = new Set(standing.filter((d) => !ours.has(d.id)).map((d) => d.lineId))
  const lines = state.lines.filter((l) => billable(l) && !l.noDiscounts && !byHand.has(l.id))
  const { discounts, times } = await offersFor(
    ctx,
    { id: orderId, channel: order.channel as Channel },
    lines.map((l) => ({
      id: l.id,
      menuItemId: l.menuItemId,
      qty: l.qty,
      grossFils: l.grossFils,
      at: idTime(l.id),
    })),
  )
  const current = standing.filter((d) => ours.has(d.id))
  const key = (x: { lineId: string | null; value: number }) => `${x.lineId}:${x.value}`
  const wanted = discounts.map((d) => ({ ...d, value: d.amountFils }))
  if (current.map(key).sort().join() === wanted.map(key).sort().join()) return

  await resetSplit(ctx, state)
  if (current.length > 0) {
    await ctx.tx
      .updateTable('ordering.discount')
      .set({ removedAt: ctx.now.toISOString(), removedBy: ctx.actor.name })
      .where(
        'id',
        'in',
        current.map((d) => d.id),
      )
      .execute()
  }
  const made = wanted.map((d) => ({ ...d, id: ctx.newId() }))
  if (made.length > 0) {
    await ctx.tx
      .insertInto('ordering.discount')
      .values(
        made.map((d) => ({
          id: d.id,
          companyId: ctx.companyId,
          branchId: ctx.branch,
          orderId,
          lineId: d.lineId,
          kind: 'amount' as const,
          value: d.value,
          reason: d.names.join(', '),
          givenBy: ctx.actor.name,
        })),
      )
      .execute()
  }
  await recordUses(
    ctx,
    orderId,
    [...times].map(([promotionId, count]) => ({
      promotionId,
      times: count,
      discountIds: made.filter((d) => d.promotionIds.includes(promotionId)).map((d) => d.id),
    })),
  )
}

onOrderChanged('ordering.promotions', applyPromotionDiscounts)
