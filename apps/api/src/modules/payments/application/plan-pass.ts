/**
 * The money for a plan month paid online has arrived: the month's pass is made, as at the till. Kept apart from
 * what asks for the money, so that booking it needs nothing else.
 */
import type { Ctx } from '../../../platform/context.ts'
import { codeForSale, issue, mealPlan, planStanding, renewed } from '../../guests/index.ts'
import type { AttemptRow } from './attempts.ts'

/** The account the money is for, or null where the money is not for a plan month. */
export async function makePlanPass(ctx: Ctx, attempt: AttemptRow): Promise<string | null> {
  if (!attempt.referenceId) return null
  const renewal = await ctx.tx
    .selectFrom('payments.planRenewal')
    .selectAll()
    .where('id', '=', attempt.referenceId)
    .executeTakeFirst()
  if (!renewal) return null
  const standing = await planStanding(ctx, renewal.subscriptionId)
  const plan = await mealPlan(ctx, standing.plan.id)
  const { id: accountId } = await issue(
    ctx,
    {
      kind: 'pass',
      amount: plan.uses,
      paidFils: attempt.amountFils,
      menuItemIds: plan.menuItemIds,
      guestId: standing.guestId,
      label: plan.name,
    },
    { origin: 'sold', code: await codeForSale(ctx, attempt.id) },
  )
  // Paid another way since the page was opened: the month is not moved twice, and this money goes back.
  if (standing.periodEnd === renewal.afterDay) {
    await renewed(ctx, renewal.subscriptionId, accountId, standing.next)
    await ctx.tx
      .insertInto('payments.subscriptionSale')
      .values({
        id: attempt.id,
        companyId: ctx.companyId,
        branchId: ctx.branch,
        subscriptionId: renewal.subscriptionId,
      })
      .execute()
  }
  await ctx.tx
    .updateTable('payments.planRenewal')
    .set({ paymentId: attempt.id })
    .where('id', '=', renewal.id)
    .execute()
  return accountId
}
