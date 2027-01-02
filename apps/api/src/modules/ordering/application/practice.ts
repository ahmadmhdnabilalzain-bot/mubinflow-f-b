import type { Channel, DrillKind, EventName, EventPayload, PracticeStatus } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { getBranch, getCompany, getDevice } from '../../identity/index.ts'
import { loadStates, type OrderRow, sumTotals } from './state.ts'

/**
 * Practise mode. This file and the few places that call it are the whole of it: the order carries the mark, its
 * events are never announced, no invoice is issued for it and payments books no money for it. Everything else in the
 * system learns of sales from those, so none of it needs to know that practise mode exists.
 */

/** A training shift ends by itself: a working day while a venue is being set up, a short lesson once it sells. */
const HOURS = { setup: 12, live: 2 }
const DRILL_MINUTES = 10

/** Orders that arrive from outside are somebody's real food and money, whoever is looking at the screen. */
const NEVER_PRACTICE: readonly Channel[] = ['table_qr', 'web', 'kiosk', 'aggregator']

const running = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('ordering.training')
    .select(['id', 'userId', 'userName', 'startedAt', 'endsAt', 'screenId', 'drill'])
    .where('branchId', '=', ctx.branch)
    .where('endedAt', 'is', null)
    .where('endsAt', '>', ctx.now.toISOString())

/** The paired device, or else this one sign-in of a browser. */
const screenOf = (ctx: Ctx) => ctx.actor.deviceId ?? ctx.actor.sessionId

/** The training shift of the person on this screen, if one is running. */
export async function myTraining(
  ctx: Ctx,
): Promise<{ id: string; endsAt: string; drill: string | null } | null> {
  const screen = screenOf(ctx)
  // Work on the whole company, such as the menu, is not done in a branch and is never practice.
  if (ctx.actor.kind !== 'user' || !ctx.actor.id || !screen || !ctx.branchId) return null
  const row = await running(ctx)
    .where('userId', '=', ctx.actor.id)
    .where('screenId', '=', screen)
    .executeTakeFirst()
  return row ?? null
}

/** What the drill on this screen pretends is gone. Null: no drill. */
export async function drillHere(ctx: Ctx): Promise<DrillKind | null> {
  return ((await myTraining(ctx))?.drill as DrillKind | undefined) ?? null
}

/** Whether something was sent to the kitchen in a shift, and whether a bill was paid off. */
async function doneIn(ctx: Ctx, trainingId: string): Promise<PracticeStatus['done']> {
  const sent = await ctx.tx
    .selectFrom('ordering.guestOrder as o')
    .innerJoin('ordering.ticket as t', 't.orderId', 'o.id')
    .select('o.id')
    .where('o.trainingId', '=', trainingId)
    .limit(1)
    .executeTakeFirst()
  const paid = await ctx.tx
    .selectFrom('ordering.guestOrder as o')
    .innerJoin('ordering.guestCheck as c', 'c.orderId', 'o.id')
    .select('o.id')
    .where('o.trainingId', '=', trainingId)
    .where('c.status', '=', 'paid')
    .limit(1)
    .executeTakeFirst()
  return { sent: sent !== undefined, paid: paid !== undefined }
}

/** The id of that shift, for a module that has to hand it to ordering later, as a seated booking does. */
export async function practiceShift(ctx: Ctx): Promise<string | null> {
  return (await myTraining(ctx))?.id ?? null
}

export async function isPractising(ctx: Ctx): Promise<boolean> {
  if (ctx.branchId) return (await myTraining(ctx)) !== null
  // Selling a card or changing the company's records names no branch, and is still done on the screen that practises.
  const screen = screenOf(ctx)
  if (ctx.actor.kind !== 'user' || !ctx.actor.id || !screen) return false
  const row = await ctx.tx
    .selectFrom('ordering.training')
    .select('id')
    .where('userId', '=', ctx.actor.id)
    .where('screenId', '=', screen)
    .where('endedAt', 'is', null)
    .where('endsAt', '>', ctx.now.toISOString())
    .executeTakeFirst()
  return row !== undefined
}

/** The training shift a new order of this kind belongs to. Null: it is a real order. */
export async function trainingFor(ctx: Ctx, channel: Channel): Promise<string | null> {
  if (NEVER_PRACTICE.includes(channel)) return null
  return (await myTraining(ctx))?.id ?? null
}

/** Whether one practice order has gone the whole way here: to the kitchen and paid. For the setup guide. */
export async function hasPractisedSale(ctx: Ctx): Promise<boolean> {
  const done = await ctx.tx
    .selectFrom('ordering.guestOrder as o')
    .innerJoin('ordering.ticket as t', 't.orderId', 'o.id')
    .innerJoin('ordering.guestCheck as c', 'c.orderId', 'o.id')
    .select('o.id')
    .where('o.branchId', '=', ctx.branch)
    .where('o.practice', '=', true)
    .where('c.status', '=', 'paid')
    .limit(1)
    .executeTakeFirst()
  return done !== undefined
}

/**
 * What one person has done on the practice till of this branch in training shifts started since a moment: for the
 * first-day list of a new colleague.
 */
export async function practisedSteps(
  ctx: Ctx,
  userId: string,
  since: string,
): Promise<{ ordered: boolean; sent: boolean; paid: boolean }> {
  const made = ctx.tx
    .selectFrom('ordering.training as s')
    .innerJoin('ordering.guestOrder as o', 'o.trainingId', 's.id')
    .where('s.branchId', '=', ctx.branch)
    .where('s.userId', '=', userId)
    .where('s.startedAt', '>=', since)
    .select('o.id')
  const ordered = await made
    .innerJoin('ordering.orderLine as l', 'l.orderId', 'o.id')
    .limit(1)
    .executeTakeFirst()
  const sent = await made.innerJoin('ordering.ticket as t', 't.orderId', 'o.id').limit(1).executeTakeFirst()
  const paid = await made
    .innerJoin('ordering.guestCheck as c', 'c.orderId', 'o.id')
    .where('c.status', '=', 'paid')
    .limit(1)
    .executeTakeFirst()
  return { ordered: !!ordered, sent: !!sent, paid: !!paid }
}

/** The only way ordering announces something about an order. */
export async function announce<N extends EventName>(
  ctx: Ctx,
  order: Pick<OrderRow, 'practice'>,
  name: N,
  payload: EventPayload<N>,
): Promise<void> {
  if (!order.practice) await ctx.emit(name, payload)
}

/** Somebody practising may not change a real order, and nobody else may change a practice one. */
export async function assertSameMode(ctx: Ctx, order: Pick<OrderRow, 'practice'>): Promise<void> {
  if (ctx.actor.kind === 'guest' && order.practice) throw notFound('Order')
  if (ctx.actor.kind !== 'user') return
  if (order.practice === (await isPractising(ctx))) return
  throw order.practice
    ? conflict('practice_order', 'This is a practice order. Start practising to change it')
    : conflict('practice_only', 'You are practising. Real orders cannot be changed')
}

export async function practiceStatus(ctx: Ctx): Promise<PracticeStatus> {
  const people = await running(ctx).orderBy('startedAt').execute()
  const mine = await myTraining(ctx)
  return {
    on: mine !== null,
    drill: (mine?.drill as DrillKind | null | undefined) ?? null,
    done: mine?.drill ? await doneIn(ctx, mine.id) : { sent: false, paid: false },
    endsAt: mine?.endsAt ?? null,
    people: people.map(({ userId, userName, startedAt, endsAt }) => ({
      userId,
      userName,
      startedAt,
      endsAt,
    })),
  }
}

/** Whether the venue sells already: it said so, or it has issued an invoice here. */
async function selling(ctx: Ctx): Promise<boolean> {
  if ((await getCompany(ctx)).setupCompletedAt) return true
  const sold = await ctx.tx
    .selectFrom('ordering.guestCheck')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where('invoiceId', 'is not', null)
    .limit(1)
    .executeTakeFirst()
  return sold !== undefined
}

/** How many practice orders the shift made and what they came to. */
async function madeIn(ctx: Ctx, trainingId: string): Promise<{ orders: number; totalFils: number }> {
  const orders = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .selectAll()
    .where('trainingId', '=', trainingId)
    .execute()
  const states = await loadStates(ctx, orders)
  const made = states.filter((s) => s.lines.some((l) => l.state !== 'removed'))
  return {
    orders: made.length,
    totalFils: made.reduce((sum, s) => sum + sumTotals(s.checks).totalFils, 0),
  }
}

/** Ends the shifts that match, and says what was made in each. */
async function finish(ctx: Ctx, which: { userId: string } | { expired: true }): Promise<number> {
  let query = ctx.tx
    .updateTable('ordering.training')
    .set({ endedAt: ctx.now.toISOString() })
    .where('branchId', '=', ctx.branch)
    .where('endedAt', 'is', null)
  query =
    'userId' in which
      ? query.where('userId', '=', which.userId)
      : query.where('endsAt', '<=', ctx.now.toISOString())
  const ended = await query.returning(['id', 'userName', 'live', 'drill']).execute()
  for (const shift of ended) {
    const made = await madeIn(ctx, shift.id)
    const drilled = shift.drill ? { drill: shift.drill, ...(await doneIn(ctx, shift.id)) } : {}
    await putAwayShift(ctx, shift.id)
    await ctx.audit('ordering.practice_stopped', {
      details: { name: shift.userName, ...made, ...drilled },
    })
    if (!shift.live) continue
    await ctx.notify({
      kind: 'ordering.practice_ended',
      severity: made.orders > 0 ? 'warning' : 'info',
      permission: 'identity.manage_company',
      params: {
        name: shift.userName,
        branch: (await getBranch(ctx, ctx.branch)).name,
        orders: made.orders,
        total: (made.totalFils / 100).toFixed(2),
      },
      link: '/settings/activity',
      dedupeKey: `practice_ended:${shift.id}`,
    })
  }
  return ended.length
}

/**
 * Starts practising on the screen in hand, and on no other: the person who takes over a shared till signs in as
 * themselves and sells for real.
 */
export async function startPractice(ctx: Ctx, drill?: DrillKind): Promise<PracticeStatus> {
  const userId = ctx.actor.id
  const screenId = screenOf(ctx)
  if (ctx.actor.kind !== 'user' || !userId || !screenId) throw notFound('Person')
  await ctx.lock(`ordering.training:${ctx.branch}`)
  await finish(ctx, { userId })
  const live = await selling(ctx)
  const id = ctx.newId()
  const minutes = drill ? DRILL_MINUTES : HOURS[live ? 'live' : 'setup'] * 60
  const endsAt = new Date(ctx.now.getTime() + minutes * 60_000).toISOString()
  const screenName = ctx.actor.deviceId ? (await getDevice(ctx, ctx.actor.deviceId))?.name : null
  await ctx.tx
    .insertInto('ordering.training')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      userId,
      userName: ctx.actor.name,
      startedBy: ctx.actor.name,
      startedAt: ctx.now.toISOString(),
      endsAt,
      screenId,
      screenName,
      live,
      drill: drill ?? null,
    })
    .execute()
  await ctx.audit('ordering.practice_started', {
    details: { name: ctx.actor.name, screen: screenName, endsAt },
  })
  if (live) {
    const branch = await getBranch(ctx, ctx.branch)
    await ctx.notify({
      kind: 'ordering.practice_started',
      severity: 'warning',
      permission: 'identity.manage_company',
      params: {
        name: ctx.actor.name,
        where: screenName ? `${branch.name}, ${screenName}` : branch.name,
        until: endsAt,
      },
      link: '/settings/activity',
      dedupeKey: `practice_started:${id}`,
    })
  }
  await ctx.live('ordering')
  return practiceStatus(ctx)
}

export async function stopPractice(ctx: Ctx, forUser?: string): Promise<PracticeStatus> {
  const userId = forUser ?? ctx.actor.id ?? ''
  await ctx.lock(`ordering.training:${ctx.branch}`)
  if (await finish(ctx, { userId })) {
    await clearPracticeOrders(ctx)
    await ctx.live('ordering')
  }
  return practiceStatus(ctx)
}

/** Puts practice orders away: off their tables, off the kitchen screen. Nothing is announced about them. */
export async function discardPractice(ctx: Ctx, orderIds: readonly string[]): Promise<void> {
  if (orderIds.length === 0) return
  const now = ctx.now.toISOString()
  const closed = await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ status: 'cancelled', closedAt: now })
    .where('id', 'in', [...orderIds])
    .where('practice', '=', true)
    // A practice bill that was paid closed its order, and its ticket would still wait in the kitchen.
    .where('status', '!=', 'cancelled')
    .returning('id')
    .execute()
  const ids = closed.map((o) => o.id)
  if (ids.length === 0) return
  await ctx.tx
    .updateTable('ordering.orderTable')
    .set({ releasedAt: now })
    .where('orderId', 'in', ids)
    .where('releasedAt', 'is', null)
    .execute()
  for (const id of ids) await ctx.live('ordering', { id })
}

/** What was made in a shift goes with it, paid or not. */
async function putAwayShift(ctx: Ctx, trainingId: string): Promise<void> {
  const made = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select('id')
    .where('trainingId', '=', trainingId)
    .execute()
  await discardPractice(
    ctx,
    made.map((o) => o.id),
  )
}

/** Shifts that ran out are closed and reported. Once nobody is practising, what was left open is put away. */
export async function endExpiredPractice(ctx: Ctx): Promise<void> {
  await finish(ctx, { expired: true })
  await clearPracticeOrders(ctx)
}

async function clearPracticeOrders(ctx: Ctx): Promise<void> {
  if (await running(ctx).executeTakeFirst()) return
  const open = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where('practice', '=', true)
    .where('status', '!=', 'cancelled')
    .execute()
  await discardPractice(
    ctx,
    open.map((o) => o.id),
  )
}
