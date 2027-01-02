import { randomBytes } from 'node:crypto'
import {
  type GuestSubscription,
  type MealPlan,
  type MealPlanInput,
  type MySubscription,
  PauseRules,
  RenewalRules,
} from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { sql } from 'kysely'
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
  // One that waits only for its money is renewed by paying: that is what it waits for.
  if (row.status === 'paused' && !row.lapsedOn) {
    throw conflict('subscription_paused', 'Resume it before renewing')
  }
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
    .set({
      accountId,
      periodStart: period.start,
      periodEnd: period.end,
      status: sql<'active' | 'ended'>`case when status = 'ended' then 'ended' else 'active' end`,
      daysLeft: null,
      lapsedOn: null,
      reminded: 0,
    })
    .where('id', '=', id)
    .execute()
  await setValueTerms(ctx, accountId, { expiresOn: period.end })
  await ctx.live('guests', { branchId: null })
}

const RULES_KEY = 'guests.subscription_pause'
const USUAL_RULES: PauseRules = { minDays: 7, perYear: 2 }

export const pauseRules = (ctx: Ctx) => ctx.setting(RULES_KEY, PauseRules, USUAL_RULES)

export async function savePauseRules(ctx: Ctx, input: PauseRules) {
  await ctx.saveSetting(RULES_KEY, input, null)
  await ctx.audit('guests.pause_rules_saved', { details: { ...input } })
}

const pausesOf = (ctx: Ctx, id: string) =>
  ctx.tx
    .selectFrom('guests.subscriptionPause')
    .select(['id', 'pausedOn', 'resumedOn'])
    .where('subscriptionId', '=', id)
    .execute()

/** Refuses a pause that would undo today's resume, or one too many for the year. */
async function notePause(ctx: Ctx, id: string, today: string) {
  const [rules, before] = [await pauseRules(ctx), await pausesOf(ctx, id)]
  if (before.some((p) => p.resumedOn === today)) {
    throw conflict('pause_same_day', 'It went on today: it can pause again tomorrow')
  }
  if (before.filter((p) => p.pausedOn > addDays(today, -365)).length >= rules.perYear) {
    throw conflict('pause_limit', `It can pause ${rules.perYear} times in twelve months`, {
      count: rules.perYear,
    })
  }
  await ctx.tx
    .insertInto('guests.subscriptionPause')
    .values({ id: ctx.newId(), companyId: ctx.companyId, subscriptionId: id, pausedOn: today })
    .execute()
}

async function noteResume(ctx: Ctx, id: string, today: string) {
  const open = (await pausesOf(ctx, id)).find((p) => p.resumedOn === null)
  // Paused before pauses were written down.
  if (!open) return
  const { minDays } = await pauseRules(ctx)
  const earliest = addDays(open.pausedOn, minDays)
  if (today < earliest) {
    throw conflict('pause_too_short', `A pause lasts at least ${minDays} days`, { days: minDays })
  }
  await ctx.tx
    .updateTable('guests.subscriptionPause')
    .set({ resumedOn: today })
    .where('id', '=', open.id)
    .execute()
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
  if (row.lapsedOn && action !== 'end') {
    throw conflict('subscription_unpaid', 'It waits for its money: pay the next month to go on')
  }
  // Resumed first, so that what was paid for can still be used after it ends.
  if (row.status === 'paused' && action !== 'pause') {
    // Ending is for good, so it needs no wait: the days left can still be used.
    if (action === 'resume') await noteResume(ctx, id, today)
    const end = addDays(today, row.daysLeft ?? 0)
    await set({ status: 'active', periodStart: today, periodEnd: end, daysLeft: null })
    await setValueTerms(ctx, row.accountId, { paused: false, expiresOn: end })
  }
  if (action === 'pause' && row.status === 'active') {
    if (row.periodEnd < today) throw conflict('subscription_lapsed', 'This month is over: renew it first')
    await notePause(ctx, id, today)
    // A month paid ahead keeps all its days.
    const from = laterDay(row.periodStart, today)
    await set({ status: 'paused', daysLeft: daysBetween(from, row.periodEnd) })
    // No day of it runs out while it waits.
    await setValueTerms(ctx, row.accountId, { paused: true, expiresOn: null })
  }
  if (action === 'end') await set({ status: 'ended', lapsedOn: null })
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
      's.lapsedOn',
      's.reminded',
      's.remindedFor',
    ])
    .orderBy('s.periodEnd')
    .limit(300)
    .execute()
  const today = localDate(ctx.now)
  const items: GuestSubscription[] = []
  for (const { accountId, guestId, priceFils, status, lapsedOn, reminded, remindedFor, ...row } of rows) {
    items.push({
      ...row,
      unpaidSince: lapsedOn,
      reminded: remindedFor === row.periodEnd ? reminded : 0,
      status: status as GuestSubscription['status'],
      priceFils: Number(priceFils),
      usesLeft: (await usesOn(ctx, guestId)).get(accountId) ?? 0,
      due: lapsedOn !== null || (status === 'active' && renewable(row.periodEnd, today)),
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
      ...(row.lapsedOn ? { unpaid: true } : {}),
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

const RENEWAL_KEY = 'guests.subscription_renewal'
const USUAL_RENEWAL: RenewalRules = { send: false, graceDays: 5 }

export const renewalRules = (ctx: Ctx) => ctx.setting(RENEWAL_KEY, RenewalRules, USUAL_RENEWAL)

export async function saveRenewalRules(ctx: Ctx, input: RenewalRules) {
  await ctx.saveSetting(RENEWAL_KEY, input, null)
  await ctx.audit('guests.renewal_rules_saved', { details: { ...input } })
}

/** The plans whose month is ending or over and not yet paid for, with what has been said about it. */
export async function renewalsDue(ctx: Ctx) {
  const rows = await ctx.tx
    .selectFrom('guests.subscription as s')
    .innerJoin('guests.mealPlan as p', 'p.id', 's.planId')
    .select(['s.id', 's.token', 's.guestId', 's.periodEnd', 's.reminded', 's.remindedFor', 'p.priceFils'])
    .where('s.status', '=', 'active')
    .where('s.periodEnd', '<=', addDays(localDate(ctx.now), 3))
    .orderBy('s.periodEnd')
    .execute()
  return rows.map(({ remindedFor, reminded, priceFils, ...row }) => ({
    ...row,
    sent: remindedFor === row.periodEnd ? reminded : 0,
    priceFils: Number(priceFils),
  }))
}

export async function noteAsked(ctx: Ctx, id: string, periodEnd: string, sent: number): Promise<void> {
  await ctx.tx
    .updateTable('guests.subscription')
    .set({ reminded: sent, remindedFor: periodEnd })
    .where('id', '=', id)
    .execute()
  await ctx.live('guests', { branchId: null })
}

/** The grace days ran out: it waits, without counting as one of the guest's own pauses. */
export async function lapse(ctx: Ctx, id: string): Promise<void> {
  const row = await lockSubscription(ctx, id)
  if (row.status !== 'active') return
  await ctx.tx
    .updateTable('guests.subscription')
    .set({ status: 'paused', daysLeft: 0, lapsedOn: localDate(ctx.now) })
    .where('id', '=', id)
    .execute()
  await ctx.audit('guests.subscription_unpaid', { entity: 'subscription', entityId: id })
  await ctx.live('guests', { branchId: null })
}

/** Where one stands, for paying its next month online. */
export async function planStanding(ctx: Ctx, id: string) {
  const row = await lockSubscription(ctx, id)
  const plan = (await listMealPlans(ctx)).find((p) => p.id === row.planId) as MealPlan
  const today = localDate(ctx.now)
  return {
    plan,
    guestId: row.guestId,
    periodEnd: row.periodEnd,
    due:
      row.status !== 'ended' &&
      (row.lapsedOn !== null || (row.status === 'active' && renewable(row.periodEnd, today))),
    /** The month the next payment buys: from the day after this one, or from today where that has passed. */
    next: periodOf(laterDay(addDays(row.periodEnd, 1), today), expiryDay),
  }
}

/** Whose plan a guest's own link is. */
export const planByToken = (ctx: PublicCtx, token: string) => byToken(ctx, token)
