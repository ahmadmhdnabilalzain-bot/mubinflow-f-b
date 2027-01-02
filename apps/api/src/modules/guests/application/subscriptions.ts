import { randomBytes } from 'node:crypto'
import type { GuestSubscription, MealPlan, MealPlanInput, MySubscription } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import type { z } from 'zod'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../platform/http.ts'
import { getCompany } from '../../identity/index.ts'
import { expiryDay } from '../domain/loyalty.ts'
import { daysBetween, laterDay, periodOf, renewable } from '../domain/subscriptions.ts'
import { requireGuest, resolveGuest } from './profiles.ts'
import { listValue, setValueTerms } from './value.ts'
import { planCard } from './wallet.ts'

/*
 * A coffee or meal plan is paid a month at a time, and each month is a prepaid pass: used, taxed and refunded as
 * any pass. Nothing is charged by itself, because no card is kept: a month that is ending is due at the till.
 */

export async function listMealPlans(ctx: Ctx): Promise<MealPlan[]> {
  const rows = await ctx.tx
    .selectFrom('guests.mealPlan')
    .select(['id', 'name', 'nameAr', 'priceFils', 'uses', 'menuItemIds', 'active'])
    .orderBy('name')
    .execute()
  return rows.map((r) => ({ ...r, priceFils: Number(r.priceFils) }))
}

export async function saveMealPlan(ctx: Ctx, id: string, input: z.output<typeof MealPlanInput>) {
  const values = { ...input, nameAr: input.nameAr || null }
  await ctx.tx
    .insertInto('guests.mealPlan')
    .values({ id, companyId: ctx.companyId, ...values })
    // What was already bought keeps what it was bought as: the pass carries its own dishes and price.
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  await ctx.audit('guests.meal_plan_saved', {
    entity: 'meal_plan',
    entityId: id,
    details: { name: input.name },
  })
  await ctx.live('guests', { branchId: null })
}

export async function mealPlan(ctx: Ctx, id: string): Promise<MealPlan> {
  const plan = (await listMealPlans(ctx)).find((p) => p.id === id && p.active)
  if (!plan) throw notFound('Plan')
  return plan
}

/** A plan and its price, for whoever is asked to approve it. Never refuses: a plan gone shows nothing. */
export const planStake = async (ctx: Ctx, id: string): Promise<MealPlan | null> =>
  (await listMealPlans(ctx)).find((p) => p.id === id) ?? null

export async function subscriptionStake(ctx: Ctx, id: string): Promise<MealPlan | null> {
  const row = await ctx.tx
    .selectFrom('guests.subscription')
    .select('planId')
    .where('id', '=', id)
    .executeTakeFirst()
  return row ? planStake(ctx, row.planId) : null
}

async function lockSubscription(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .selectFrom('guests.subscription')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Subscription')
  return row
}

/** The first month, or the next: it starts today, or when the month already paid for ends. */
export async function startSubscription(
  ctx: Ctx,
  input: { planId: string; guestId: string; accountId: string },
): Promise<{ id: string }> {
  const guest = await requireGuest(ctx, input.guestId)
  const id = ctx.newId()
  const period = periodOf(localDate(ctx.now), expiryDay)
  await ctx.tx
    .insertInto('guests.subscription')
    .values({
      id,
      companyId: ctx.companyId,
      planId: input.planId,
      guestId: guest.id,
      accountId: input.accountId,
      token: randomBytes(18).toString('base64url'),
      periodStart: period.start,
      periodEnd: period.end,
    })
    .execute()
  await setValueTerms(ctx, input.accountId, { expiresOn: period.end })
  await ctx.live('guests', { branchId: null })
  return { id }
}

/** What the next month would be. Refuses one that cannot be renewed yet. */
export async function nextMonth(ctx: Ctx, id: string) {
  const row = await lockSubscription(ctx, id)
  if (row.status === 'ended') throw conflict('subscription_ended', 'This subscription has ended')
  if (row.status === 'paused') throw conflict('subscription_paused', 'Resume it before renewing')
  const today = localDate(ctx.now)
  if (!renewable(row.periodEnd, today)) {
    throw conflict('renew_early', 'It can be renewed in the week before it ends')
  }
  const after = addDays(row.periodEnd, 1)
  return {
    planId: row.planId,
    guestId: row.guestId,
    period: periodOf(laterDay(after, today), expiryDay),
  }
}

export async function renewed(
  ctx: Ctx,
  id: string,
  accountId: string,
  period: { start: string; end: string },
): Promise<void> {
  await ctx.tx
    .updateTable('guests.subscription')
    .set({ accountId, periodStart: period.start, periodEnd: period.end })
    .where('id', '=', id)
    .execute()
  await setValueTerms(ctx, accountId, { expiresOn: period.end })
  await ctx.live('guests', { branchId: null })
}

export async function changeSubscription(
  ctx: Ctx,
  id: string,
  action: 'pause' | 'resume' | 'end',
): Promise<void> {
  const row = await lockSubscription(ctx, id)
  if (row.status === 'ended') {
    if (action === 'end') return
    throw conflict('subscription_ended', 'This subscription has ended')
  }
  const today = localDate(ctx.now)
  const set = (change: object) =>
    ctx.tx.updateTable('guests.subscription').set(change).where('id', '=', id).execute()
  // Resumed first, so that what was paid for can still be used after it ends.
  if (row.status === 'paused' && action !== 'pause') {
    const end = addDays(today, row.daysLeft ?? 0)
    await set({ status: 'active', periodStart: today, periodEnd: end, daysLeft: null })
    await setValueTerms(ctx, row.accountId, { paused: false, expiresOn: end })
  }
  if (action === 'pause' && row.status === 'active') {
    if (row.periodEnd < today) throw conflict('subscription_lapsed', 'This month is over: renew it first')
    // A month paid ahead keeps all its days.
    const from = laterDay(row.periodStart, today)
    await set({ status: 'paused', daysLeft: daysBetween(from, row.periodEnd) })
    // No day of it runs out while it waits.
    await setValueTerms(ctx, row.accountId, { paused: true, expiresOn: null })
  }
  if (action === 'end') await set({ status: 'ended' })
  await ctx.audit(`guests.subscription_${action}`, { entity: 'subscription', entityId: id })
  await ctx.live('guests', { branchId: null })
}

const usesOn = async (ctx: Ctx, guestId: string) =>
  new Map((await listValue(ctx, guestId)).map((a) => [a.id, a.balance]))

export async function listSubscriptions(ctx: Ctx): Promise<GuestSubscription[]> {
  const rows = await ctx.tx
    .selectFrom('guests.subscription as s')
    .innerJoin('guests.mealPlan as p', 'p.id', 's.planId')
    .innerJoin('guests.guest as g', 'g.id', 's.guestId')
    .select([
      's.id',
      's.token',
      's.status',
      's.periodEnd',
      's.accountId',
      's.guestId',
      'g.name as guestName',
      'p.name as plan',
      'p.nameAr as planAr',
      'p.priceFils',
    ])
    .orderBy('s.periodEnd')
    .limit(300)
    .execute()
  const today = localDate(ctx.now)
  const items: GuestSubscription[] = []
  for (const { accountId, guestId, priceFils, status, ...row } of rows) {
    items.push({
      ...row,
      status: status as GuestSubscription['status'],
      priceFils: Number(priceFils),
      usesLeft: (await usesOn(ctx, guestId)).get(accountId) ?? 0,
      due: status === 'active' && renewable(row.periodEnd, today),
    })
  }
  return items
}

/** The company and subscription a guest's link stands for. */
async function byToken(ctx: PublicCtx, token: string) {
  const found = await withSystem(ctx.services.db, (tx) =>
    tx
      .selectFrom('guests.subscription')
      .select(['id', 'companyId'])
      .where('token', '=', token)
      .executeTakeFirst(),
  )
  if (!found) throw notFound('Subscription')
  return found
}

const inside = <T>(ctx: PublicCtx, companyId: string, work: (c: Ctx) => Promise<T>) =>
  runAs(ctx.services, { companyId, actor: SYSTEM_ACTOR }, work)

export async function mySubscription(ctx: PublicCtx, token: string): Promise<MySubscription> {
  const found = await byToken(ctx, token)
  return inside(ctx, found.companyId, async (c) => {
    const row = await lockSubscription(c, found.id)
    const plan = (await listMealPlans(c)).find((p) => p.id === row.planId) as MealPlan
    const guest = await resolveGuest(c, row.guestId)
    return {
      venue: (await getCompany(c)).name,
      name: guest?.name.split(' ')[0] ?? '',
      plan: plan.name,
      planAr: plan.nameAr ?? null,
      status: row.status as MySubscription['status'],
      periodEnd: row.periodEnd,
      usesLeft: (await usesOn(c, row.guestId)).get(row.accountId) ?? 0,
    }
  })
}

/** The subscription as a card for the guest's wallet, while it runs. */
export async function myPlanWallet(ctx: PublicCtx, token: string) {
  const found = await byToken(ctx, token)
  return inside(ctx, found.companyId, async (c) => {
    const row = await lockSubscription(c, found.id)
    const plan = (await listMealPlans(c)).find((p) => p.id === row.planId) as MealPlan
    const guest = await resolveGuest(c, row.guestId)
    if (!guest || row.status === 'ended') throw notFound('Subscription')
    const about = {
      id: row.id,
      name: plan.name,
      nameAr: plan.nameAr ?? null,
      periodEnd: row.periodEnd,
      guest,
    }
    return planCard(c, about, guest.language as 'en' | 'ar')
  })
}

export async function changeMySubscription(
  ctx: PublicCtx,
  token: string,
  action: 'pause' | 'resume' | 'end',
) {
  const found = await byToken(ctx, token)
  await inside(ctx, found.companyId, (c) => changeSubscription(c, found.id, action))
  return { ok: true as const }
}
