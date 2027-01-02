import {
  type BodyOf,
  type ChoosePlanInput,
  INCLUDED,
  type PlanPrice,
  type Subscription,
  type subscriptionApi,
} from '@mubinflow/contracts'
import { addDays, businessDay, daysBetween } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, invalid } from '../../../platform/errors.ts'
import { DAYS } from '../domain/account.ts'
import { changeFils } from '../domain/billing.ts'
import { COMPANY_CLOSING_HOUR } from './account.ts'
import { listCharges } from './charges.ts'
import { refreshLicences } from './licence.ts'
import { sellerCompanies } from './sellers.ts'

const ok = { ok: true as const }

/** The account changed: venue servers hear of it, and open screens. */
export async function changed(ctx: Ctx): Promise<void> {
  await refreshLicences(ctx)
  await ctx.live('operator', { branchId: null })
}

export const today = (ctx: Ctx) => businessDay(ctx.now, COMPANY_CLOSING_HOUR)

/** One change of a company's subscription at a time: the office and the seller may both be at it. */
export const lockSubscription = (ctx: Ctx) => ctx.lock('operator.subscription')

export const findSubscription = (ctx: Ctx) =>
  ctx.tx.selectFrom('operator.subscription').selectAll().executeTakeFirst()

/** The seller's price list, with a reseller's own prices over it. */
export async function priceList(tx: Ctx['tx'], resellerId: string | null): Promise<PlanPrice[]> {
  const rows = await tx.selectFrom('operator.plan').selectAll().orderBy('sort').execute()
  const own = resellerId
    ? await tx.selectFrom('operator.resellerPrice').selectAll().where('resellerId', '=', resellerId).execute()
    : []
  return rows.map((r) => {
    const price = own.find((p) => p.code === r.code) ?? r
    return {
      code: r.code,
      kind: r.kind as PlanPrice['kind'],
      monthlyFils: price.monthlyFils,
      yearlyFils: price.yearlyFils,
    }
  })
}

/** The firm this company buys from, when it is not the seller itself. */
export const resellerOf = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('operator.customerOf as o')
    .innerJoin('operator.reseller as r', 'r.id', 'o.resellerId')
    .selectAll('r')
    .executeTakeFirst()

export const planPrices = async (ctx: Ctx) => priceList(ctx.tx, (await resellerOf(ctx))?.id ?? null)

const business = (ctx: Ctx) => ctx.tx.selectFrom('operator.business').selectAll().executeTakeFirstOrThrow()

/** New companies of an installation that sells start on a trial, without a card. */
export async function startTrial(ctx: Ctx): Promise<void> {
  const seller = await business(ctx)
  if (!seller.selling || (await sellerCompanies(ctx.tx)).includes(ctx.companyId)) return
  await lockSubscription(ctx)
  if (await findSubscription(ctx)) return
  await ctx.tx
    .insertInto('operator.subscription')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      status: 'trial',
      trialEndsOn: addDays(today(ctx), seller.trialDays - 1),
    })
    .execute()
}

/** Days of pause used or planned in the year around a date. */
async function pauseDays(ctx: Ctx, around: string): Promise<number> {
  const since = addDays(around, -365)
  const taken = await ctx.tx.selectFrom('operator.pause').select(['fromDate', 'untilDate']).execute()
  return taken
    .filter((p) => p.untilDate >= since)
    .reduce((sum, p) => sum + daysBetween(p.fromDate, p.untilDate) + 1, 0)
}

export async function viewSubscription(ctx: Ctx): Promise<Subscription> {
  const row = await findSubscription(ctx)
  const seller = await business(ctx)
  const now = today(ctx)
  const reseller = await resellerOf(ctx)
  const contact = reseller ?? seller
  return {
    status: (row?.status ?? null) as Subscription['status'],
    plan: (row?.plan ?? null) as Subscription['plan'],
    addons: (row?.addons ?? []) as Subscription['addons'],
    period: (row?.period ?? 'month') as Subscription['period'],
    price: (row?.price ?? []) as Subscription['price'],
    trialEndsOn: row?.status === 'trial' ? row.trialEndsOn : null,
    pausedFrom: row?.pausedUntil && row.pausedUntil >= now ? row.pausedFrom : null,
    pausedUntil: row?.pausedUntil && row.pausedUntil >= now ? row.pausedUntil : null,
    suspendFrom: row?.suspendFrom ?? null,
    pauseDaysLeft: Math.max(0, DAYS.pauseYearly - (await pauseDays(ctx, now))),
    pausePercent: seller.pausePercent,
    charges: await listCharges(ctx),
    plans: await planPrices(ctx),
    support: {
      name: reseller?.name ?? null,
      phone: contact.supportPhone,
      email: contact.supportEmail,
      hours: contact.supportHours,
      urgentHours: contact.supportUrgentHours,
      normalHours: contact.supportNormalHours,
    },
  }
}

/** The monthly list price of a set of plan and add-ons. */
const monthly = (prices: PlanPrice[], codes: string[]) =>
  codes.reduce((sum, code) => sum + (prices.find((p) => p.code === code)?.monthlyFils ?? 0), 0)

/**
 * Takes a plan. What it includes applies at once; the price applies from the next invoice. The price is kept with the
 * subscription, so a later change of the price list does not change it.
 */
export async function choosePlan(ctx: Ctx, input: ChoosePlanInput) {
  await lockSubscription(ctx)
  const before = await findSubscription(ctx)
  const addons = [...new Set(input.addons)].filter(
    (addon) => !INCLUDED[input.plan].some((f) => (INCLUDED[addon] as readonly string[]).includes(f)),
  )
  const prices = await planPrices(ctx)
  const price = [input.plan, ...addons].map((code) => {
    const found = prices.find((p) => p.code === code)
    if (!found) throw invalid('unknown_plan', 'This plan does not exist')
    return { code, fils: input.period === 'year' ? found.yearlyFils : found.monthlyFils }
  })
  // What is left of a trial stays free.
  const freeUntil = before?.status === 'trial' ? before.trialEndsOn : null
  const billedThrough =
    before?.status === 'active'
      ? before.billedThrough
      : freeUntil && freeUntil >= today(ctx)
        ? freeUntil
        : addDays(today(ctx), -1)
  // What was already paid for is settled by the day on the next invoice, up or down.
  const adjust =
    (before?.adjustFils ?? 0) +
    (before?.status === 'active' && before.billedThrough && before.billedThrough >= today(ctx)
      ? changeFils(
          monthly(prices, [before.plan as string, ...before.addons]),
          monthly(prices, [input.plan, ...addons]),
          daysBetween(today(ctx), before.billedThrough) + 1,
        )
      : 0)
  const values = {
    adjustFils: adjust,
    status: 'active' as const,
    plan: input.plan,
    addons,
    period: input.period,
    price: json(price),
    billedThrough,
  }
  await ctx.tx
    .insertInto('operator.subscription')
    .values({ id: ctx.newId(), companyId: ctx.companyId, ...values })
    .onConflict((c) => c.column('companyId').doUpdateSet(values))
    .execute()
  await ctx.audit('operator.plan_chosen', { details: { plan: input.plan, addons, period: input.period } })
  await changed(ctx)
  return ok
}

async function requireSubscription(ctx: Ctx) {
  await lockSubscription(ctx)
  const row = await findSubscription(ctx)
  if (!row) throw conflict('not_billed', 'This company has no subscription')
  return row
}

/** A season closed, for example the summer. It starts tomorrow at the earliest, so no day is cut in half. */
export async function pause(ctx: Ctx, input: BodyOf<typeof subscriptionApi.pauseSubscription>) {
  const row = await requireSubscription(ctx)
  const now = today(ctx)
  if (row.status !== 'active') throw conflict('pause_needs_plan', 'Choose a plan before pausing')
  if (row.pausedUntil && row.pausedUntil >= now)
    throw conflict('already_paused', 'A pause is already planned')
  if (input.from <= now) throw invalid('pause_too_soon', 'A pause starts tomorrow at the earliest')
  if (input.until < input.from) throw invalid('pause_backwards', 'The last day is before the first')
  const days = daysBetween(input.from, input.until) + 1
  if (days + (await pauseDays(ctx, input.from)) > DAYS.pauseYearly) {
    throw invalid('pause_too_long', `A pause can be at most ${DAYS.pauseYearly} days within a year`)
  }
  await ctx.tx
    .insertInto('operator.pause')
    .values({ id: ctx.newId(), companyId: ctx.companyId, fromDate: input.from, untilDate: input.until })
    .execute()
  await ctx.tx
    .updateTable('operator.subscription')
    .set({ pausedFrom: input.from, pausedUntil: input.until })
    .where('id', '=', row.id)
    .execute()
  await ctx.audit('operator.paused', { details: { ...input } })
  await changed(ctx)
  return ok
}

/** Ends a pause at once, or cancels one that has not begun. */
export async function resume(ctx: Ctx) {
  const row = await requireSubscription(ctx)
  const now = today(ctx)
  if (!row.pausedFrom || !row.pausedUntil || row.pausedUntil < now) {
    throw conflict('not_paused', 'There is no pause to end')
  }
  const started = row.pausedFrom <= now
  const current = ctx.tx.selectFrom('operator.pause').select('id').where('fromDate', '=', row.pausedFrom)
  if (started && row.pausedFrom < now) {
    await ctx.tx
      .updateTable('operator.pause')
      .set({ untilDate: addDays(now, -1) })
      .where('id', 'in', current)
      .execute()
  } else {
    await ctx.tx.deleteFrom('operator.pause').where('id', 'in', current).execute()
  }
  await ctx.tx
    .updateTable('operator.subscription')
    .set({ pausedFrom: null, pausedUntil: null })
    .where('id', '=', row.id)
    .execute()
  await ctx.audit('operator.resumed')
  await changed(ctx)
  return ok
}

export async function setTrial(ctx: Ctx, endsOn: string) {
  await lockSubscription(ctx)
  if (endsOn < today(ctx)) throw invalid('trial_past', 'Choose a day that has not passed')
  const row = await findSubscription(ctx)
  if (row?.status === 'active') throw conflict('already_paying', 'This customer already has a plan')
  await ctx.tx
    .insertInto('operator.subscription')
    .values({ id: ctx.newId(), companyId: ctx.companyId, status: 'trial', trialEndsOn: endsOn })
    .onConflict((c) => c.column('companyId').doUpdateSet({ trialEndsOn: endsOn }))
    .execute()
  await ctx.audit('operator.trial_set', { details: { endsOn } })
  await changed(ctx)
  return ok
}

/** Announces that the account stops. With notice, so a restaurant is never surprised. */
export async function suspend(ctx: Ctx, input: { from: string; reason: string }) {
  const row = await requireSubscription(ctx)
  const earliest = addDays(today(ctx), DAYS.suspensionNotice)
  if (input.from < earliest) {
    throw invalid('short_notice', `Give at least ${DAYS.suspensionNotice} days' notice`, { earliest })
  }
  await ctx.tx
    .updateTable('operator.subscription')
    .set({ suspendFrom: input.from, suspendReason: input.reason })
    .where('id', '=', row.id)
    .execute()
  await ctx.audit('operator.suspension_announced', { details: { ...input } })
  await ctx.notify({
    kind: 'operator.suspension',
    severity: 'critical',
    params: { date: input.from },
    link: '/settings/subscription',
    permission: 'operator.manage_subscription',
  })
  await changed(ctx)
  return ok
}

export async function unsuspend(ctx: Ctx) {
  const row = await requireSubscription(ctx)
  // While it was stopped there was no service to charge for.
  const stopped = !!row.suspendFrom && row.suspendFrom <= today(ctx)
  const skipTo = addDays(today(ctx), -1)
  await ctx.tx
    .updateTable('operator.subscription')
    .set({
      suspendFrom: null,
      suspendReason: null,
      ...(stopped && row.billedThrough && row.billedThrough < skipTo ? { billedThrough: skipTo } : {}),
    })
    .where('id', '=', row.id)
    .execute()
  await ctx.audit('operator.suspension_lifted')
  await changed(ctx)
  return ok
}
