import type { Ctx } from '../../../platform/context.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { offerDiscountIds } from '../../catalog/index.ts'
import { listNames } from '../../identity/index.ts'
import { type DiscountRule, openShares } from '../domain/money.ts'
import { givenAway, takenBack } from './money-rules.ts'
import { announce } from './practice.ts'
import { readSettings } from './settings.ts'
import { about, markChanged, tableIdsOf, touched } from './shared.ts'
import {
  assertUnpaid,
  billable,
  discountRules,
  hasFixedPayments,
  loadState,
  lockOpenOrder,
  priced,
  resetSplit,
} from './state.ts'

interface DiscountInput {
  lineId?: string | null | undefined
  kind: 'percent' | 'amount' | 'free'
  value: number
  reason: string
}

/**
 * Gives a discount on a line or the whole order. What a person may give is limited by the total share taken
 * off, so two small discounts cannot add up past the limit. Above it, a manager approves with their PIN.
 */
export async function addDiscount(
  ctx: Ctx,
  orderId: string,
  input: DiscountInput,
  /** byStaff: somebody of the staff gives this away, as against a reward or something the system puts right. */
  options: { paidFor?: boolean; byStaff?: boolean } = {},
): Promise<string> {
  const order = await lockOpenOrder(ctx, orderId)
  const state = await loadState(ctx, order)
  const lineId = input.lineId ?? null
  const line = lineId ? state.lines.find((l) => l.id === lineId && billable(l)) : null
  if (lineId && !line) throw notFound('Item')
  if (line) assertUnpaid(state, [line.id])
  else if (hasFixedPayments(state)) throw conflict('already_paid', 'Money was already taken for this order')

  // Giving away a dish that went wrong stays possible; a reward or a code is a discount like any other.
  const comp = input.kind === 'free' && !options.paidFor
  if (line?.noDiscounts && !comp) {
    throw conflict('no_discounts', `${line.name} takes no discounts`, { about: line.name })
  }
  const rule: DiscountRule = { lineId, kind: input.kind, value: input.value }
  const rules = [...discountRules(state.discounts).filter((d) => d.lineId !== lineId), rule]
  const lines = priced(state.lines).filter((l) => (!lineId || l.id === lineId) && (comp || !l.noDiscounts))
  const gross = lines.reduce((s, l) => s + l.grossFils, 0)
  if (gross === 0) throw conflict('nothing_to_discount', 'There is nothing to discount yet')
  const counted = new Set(lines.map((l) => l.id))
  const after = openShares(priced(state.lines), rules)
    .filter((s) => counted.has(s.lineId))
    .reduce((s, x) => s + x.amountFils, 0)
  const shareBp = Math.ceil(((gross - after) * 10_000) / gross)

  // A reward the guest paid for with points is not the staff member's to limit.
  const limits = await readSettings(ctx)
  if (!options.paidFor) {
    if (shareBp > limits.managerDiscountBp) await ctx.allow('ordering.discount_any')
    else if (shareBp > limits.staffDiscountBp && !ctx.can('ordering.discount_any')) {
      await ctx.allow('ordering.discount_large')
    }
  }

  await resetSplit(ctx, state)
  const now = ctx.now.toISOString()
  const replaced = await ctx.tx
    .updateTable('ordering.discount')
    .set({ removedAt: now, removedBy: ctx.actor.name })
    .where('orderId', '=', orderId)
    .where('lineId', lineId ? '=' : 'is', lineId)
    .where('removedAt', 'is', null)
    .returning('id')
    .execute()
  const approver = ctx.approvedBy
    ? ((await listNames(ctx)).find((p) => p.id === ctx.approvedBy)?.name ?? null)
    : null
  const id = ctx.newId()
  await ctx.tx
    .insertInto('ordering.discount')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      orderId,
      lineId,
      kind: input.kind,
      value: input.value,
      reason: input.reason,
      givenBy: ctx.actor.name,
      approvedBy: ctx.approvedBy,
      approvedByName: approver,
    })
    .execute()
  const tables = await tableIdsOf(ctx, orderId)
  if (options.byStaff) {
    for (const old of replaced) await takenBack(ctx, old.id)
    await givenAway(ctx, { orderId, key: id, deltaFils: gross - after })
  }
  for (const old of replaced) {
    await announce(ctx, order, 'ordering.discount_removed', { ...about(order, tables), discountId: old.id })
  }
  await announce(ctx, order, 'ordering.discount_given', {
    ...about(order, tables),
    discountId: id,
    kind: input.kind,
    value: input.value,
    reason: input.reason,
    byName: ctx.actor.name,
    approvedByName: approver,
  })
  await ctx.audit('ordering.discount_given', {
    entity: 'order',
    entityId: orderId,
    details: {
      number: order.number,
      name: line?.name ?? null,
      kind: input.kind,
      value: input.value,
      valueFils: gross - after,
      reason: input.reason,
      ...(await markChanged(ctx, order)),
    },
  })
  await touched(ctx, orderId)
  return id
}

export async function removeDiscount(ctx: Ctx, discountId: string): Promise<string> {
  const found = await ctx.tx
    .selectFrom('ordering.discount')
    .select(['orderId'])
    .where('id', '=', discountId)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!found) throw notFound('Discount')
  const order = await lockOpenOrder(ctx, found.orderId)
  const state = await loadState(ctx, order)
  if (hasFixedPayments(state)) throw conflict('already_paid', 'Money was already taken for this order')
  const discount = state.discounts.find((d) => d.id === discountId)
  if (!discount) throw notFound('Discount')
  // It would only come back: an offer follows what is on the order. Another discount on the dish replaces it.
  if ((await offerDiscountIds(ctx, order.id)).has(discountId)) {
    throw conflict('offer_discount', 'This comes from an offer. End the offer, or discount the dish yourself')
  }
  await resetSplit(ctx, state)
  await ctx.tx
    .updateTable('ordering.discount')
    .set({ removedAt: ctx.now.toISOString(), removedBy: ctx.actor.name })
    .where('id', '=', discountId)
    .execute()
  await takenBack(ctx, discountId)
  await announce(ctx, order, 'ordering.discount_removed', {
    ...about(order, await tableIdsOf(ctx, order.id)),
    discountId,
  })
  await ctx.audit('ordering.discount_removed', {
    entity: 'order',
    entityId: order.id,
    details: { number: order.number, reason: discount.reason, ...(await markChanged(ctx, order)) },
  })
  await touched(ctx, order.id)
  return order.id
}
