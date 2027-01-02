/**
 * A plan month that is due (7.12.13): the guest is sent their own page, where they pay it, and is reminded twice.
 * Past the venue's grace days the plan waits for its money. No card is kept and nothing is charged by itself.
 */
import { formatAed, localDate } from '@mubinflow/core'
import { sql } from 'kysely'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid } from '../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../platform/http.ts'
import {
  askDue,
  graceOver,
  guestContact,
  lapse,
  noteAsked,
  planByToken,
  planStanding,
  renewalRules,
  renewalsDue,
} from '../../guests/index.ts'
import { canMessageGuests, sendGuestLink } from '../../inbox/index.ts'
import { activeAccount } from './account.ts'
import { onlinePayment, startOnlinePayment } from './online.ts'
import { isSecondMonth } from './plan-return.ts'

const GUEST = { ...SYSTEM_ACTOR, kind: 'guest' as const, name: 'Plan page' }

/** Runs for the holder of the plan's link, in the branch that sold its latest month. */
async function forPlan<T>(
  ctx: PublicCtx,
  token: string,
  work: (c: Ctx, id: string) => Promise<T>,
): Promise<T> {
  const found = await planByToken(ctx, token)
  const sale = await runAs(ctx.services, { companyId: found.companyId, actor: GUEST }, (c) =>
    c.tx
      .selectFrom('payments.subscriptionSale')
      .select('branchId')
      .where('subscriptionId', '=', found.id)
      .orderBy('id', 'desc')
      .executeTakeFirst(),
  )
  if (!sale) throw invalid('online_payments_off', 'Online payment is not set up')
  return runAs(ctx.services, { companyId: found.companyId, branchId: sale.branchId, actor: GUEST }, (c) =>
    work(c, found.id),
  )
}

const stable = async (ctx: Ctx, a: string, b: string) =>
  (await sql<{ id: string }>`select platform.stable_id(${a}::text, ${b}::text) as id`.execute(ctx.tx)).rows[0]
    ?.id as string

export function planDue(ctx: PublicCtx, token: string, payment?: string) {
  return forPlan(ctx, token, async (c, id) => {
    let confirming = false
    let returned = false
    if (payment) {
      const ours = await c.tx
        .selectFrom('payments.attempt as a')
        .innerJoin('payments.planRenewal as r', 'r.id', 'a.referenceId')
        .select('a.id')
        .where('a.id', '=', payment)
        .where('r.subscriptionId', '=', id)
        .executeTakeFirst()
      if (ours) {
        confirming = (await onlinePayment(c, payment)).state === 'waiting'
        returned = await isSecondMonth(c, payment)
      }
    }
    const standing = await planStanding(c, id)
    return {
      priceFils: standing.plan.priceFils,
      due: standing.due,
      online: !!(await activeAccount(c)),
      confirming,
      ...(returned ? { returned: true } : {}),
    }
  })
}

export function payPlan(ctx: PublicCtx, token: string, language: 'en' | 'ar'): Promise<{ payUrl: string }> {
  return forPlan(ctx, token, async (c, id) => {
    await c.lock(`payments.plan_renewal:${id}`)
    const standing = await planStanding(c, id)
    if (!standing.due) throw conflict('renew_early', 'It can be renewed in the week before it ends')
    // One month, one row: pressing Pay again finds the same payment page.
    const renewalId = await stable(c, id, standing.periodEnd)
    const amountFils = standing.plan.priceFils
    await c.tx
      .insertInto('payments.planRenewal')
      .values({
        id: renewalId,
        companyId: c.companyId,
        branchId: c.branch,
        subscriptionId: id,
        afterDay: standing.periodEnd,
        amountFils,
        createdAt: c.now.toISOString(),
      })
      .onConflict((oc) => oc.column('id').doUpdateSet({ amountFils }))
      .execute()
    const { payUrl } = await startOnlinePayment(c, {
      purpose: 'gift_card',
      reference: renewalId,
      amountFils,
      tipFils: 0,
      returnPath: `/meal-plan/${token}`,
      language,
    })
    return { payUrl }
  })
}

/** Once a day: what is due is asked for, and what stayed unpaid past the grace days waits. */
export async function askForPlanMonths(ctx: Ctx): Promise<void> {
  const rules = await renewalRules(ctx)
  if (!rules.send) return
  const today = localDate(ctx.now)
  const canSend = await canMessageGuests(ctx, 'payment_link')
  for (const plan of await renewalsDue(ctx)) {
    let sent = plan.sent
    if (canSend && askDue(today, plan.periodEnd, rules.graceDays, sent)) {
      const contact = await guestContact(ctx, { id: plan.guestId })
      if (contact?.phone) {
        await sendGuestLink(ctx, {
          kind: 'payment_link',
          phone: contact.phone,
          link: `${ctx.services.guestUrl()}/meal-plan/${plan.token}`,
          number: '',
          amount: formatAed(plan.priceFils),
          language: contact.language,
          key: `plan:${plan.id}:${plan.periodEnd}:${sent + 1}`,
        })
        sent += 1
        await noteAsked(ctx, plan.id, plan.periodEnd, sent)
      }
    }
    // Only somebody who was asked is made to wait.
    if (sent > 0 && graceOver(today, plan.periodEnd, rules.graceDays)) await lapse(ctx, plan.id)
  }
}
