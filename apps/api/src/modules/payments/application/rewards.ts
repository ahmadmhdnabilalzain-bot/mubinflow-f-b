import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { cancelRedemption, redeem } from '../../guests/index.ts'
import { addDiscount, checkForPayment, removeDiscount } from '../../ordering/index.ts'
import { lockCheckMoney, reservedFils } from './money.ts'

const use = (ctx: Ctx, checkId: string) =>
  ctx.tx
    .selectFrom('payments.rewardUse')
    .selectAll()
    .where('checkId', '=', checkId)
    .where('removedAt', 'is', null)
    .executeTakeFirst()

export async function appliedReward(ctx: Ctx, checkId: string) {
  const found = await use(ctx, checkId)
  return found ? { rewardId: found.rewardId, name: found.name, nameAr: found.nameAr } : null
}

/**
 * Takes points or stamps and gives what they buy as a discount, before any money is taken. One reward on a bill,
 * and on the whole bill: split it afterwards.
 */
export async function addReward(ctx: Ctx, checkId: string, rewardId: string): Promise<void> {
  await lockCheckMoney(ctx, checkId)
  const check = await checkForPayment(ctx, checkId)
  if (!check) throw notFound('Check')
  if (check.status === 'paid') throw conflict('check_paid', 'This check is already paid')
  // Points are real even when the bill is not.
  if (check.practice) throw conflict('practice_no_rewards', 'A practice bill cannot use points')
  if (!check.guestId) throw invalid('no_guest', 'Find the guest first')
  if (!check.rest) throw conflict('reward_before_split', 'Use the reward before splitting the bill')
  // A terminal or a guest's page is taking an amount: the bill must not shrink under it.
  if ((await reservedFils(ctx, checkId)) > 0) {
    throw conflict('payment_in_progress', 'Somebody else is paying this bill right now')
  }
  if (await use(ctx, checkId)) throw conflict('reward_already', 'This bill already has a reward')
  const redemption = await redeem(ctx, {
    guestId: check.guestId,
    rewardId,
    checkId,
    upToFils: check.openFils,
  })

  let lineId: string | null = null
  let value = Math.min(redemption.amountFils ?? 0, check.openFils)
  if (redemption.gives === 'item') {
    // One of the dearest item on the bill that the reward gives.
    const units = check.lines
      .filter((l) => l.menuItemId && redemption.menuItemIds.includes(l.menuItemId))
      .map((l) => ({ lineId: l.lineId, fils: Math.round((l.grossFils * 1000) / l.qty) }))
      .sort((a, b) => b.fils - a.fils)
    const best = units[0]
    if (!best) throw invalid('reward_item_missing', 'Nothing on this bill is covered by the reward')
    lineId = best.lineId
    value = best.fils
  }
  const discountId = await addDiscount(
    ctx,
    check.orderId,
    { lineId, kind: 'amount', value, reason: redemption.name },
    { paidFor: true },
  )
  await ctx.tx
    .insertInto('payments.rewardUse')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      checkId,
      rewardId,
      redemptionId: redemption.redemptionId,
      discountId,
      name: redemption.name,
      nameAr: redemption.nameAr,
    })
    .execute()
  await ctx.live('payments', { id: checkId })
}

export async function removeReward(ctx: Ctx, checkId: string): Promise<void> {
  await lockCheckMoney(ctx, checkId)
  const found = await use(ctx, checkId)
  if (!found) throw notFound('Reward')
  await removeDiscount(ctx, found.discountId)
  await cancelRedemption(ctx, { redemptionId: found.redemptionId })
  await ctx.tx
    .updateTable('payments.rewardUse')
    .set({ removedAt: ctx.now.toISOString() })
    .where('id', '=', found.id)
    .execute()
  await ctx.live('payments', { id: checkId })
}
