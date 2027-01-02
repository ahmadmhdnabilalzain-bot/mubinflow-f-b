import type { EventName, EventPayload, PracticeStatus } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { listNames } from '../../identity/index.ts'
import type { OrderRow } from './state.ts'

/**
 * Practise mode. This file and the few places that call it are the whole of it: the order carries the mark, its
 * events are never announced, no invoice is issued for it and payments books no money for it. Everything else in the
 * system learns of sales from those, so none of it needs to know that practise mode exists.
 */

/** A training shift ends by itself, long enough for a working day. */
const LASTS_HOURS = 12

const running = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('ordering.training')
    .select(['userId', 'userName', 'startedAt', 'endsAt'])
    .where('branchId', '=', ctx.branch)
    .where('endedAt', 'is', null)
    .where('endsAt', '>', ctx.now.toISOString())

export async function isPractising(ctx: Ctx): Promise<boolean> {
  if (ctx.actor.kind !== 'user') return false
  return (await running(ctx).where('userId', '=', ctx.actor.id).executeTakeFirst()) !== undefined
}

/** Whether anybody in this branch has ever practised. For the setup guide. */
export async function hasPractised(ctx: Ctx): Promise<boolean> {
  const any = await ctx.tx
    .selectFrom('ordering.training')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .limit(1)
    .executeTakeFirst()
  return any !== undefined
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
  const mine = people.find((p) => p.userId === ctx.actor.id)
  return { on: mine !== undefined, endsAt: mine?.endsAt ?? null, people }
}

export async function startPractice(ctx: Ctx, forUser?: string): Promise<PracticeStatus> {
  const userId = forUser ?? ctx.actor.id ?? ''
  await ctx.lock(`ordering.training:${ctx.branch}`)
  const person = (await listNames(ctx)).find((p) => p.id === userId && p.active)
  if (!person) throw notFound('Person')
  await ctx.tx
    .updateTable('ordering.training')
    .set({ endedAt: ctx.now.toISOString() })
    .where('branchId', '=', ctx.branch)
    .where('userId', '=', userId)
    .where('endedAt', 'is', null)
    .execute()
  await ctx.tx
    .insertInto('ordering.training')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      userId,
      userName: person.name,
      startedBy: ctx.actor.name,
      startedAt: ctx.now.toISOString(),
      endsAt: new Date(ctx.now.getTime() + LASTS_HOURS * 3_600_000).toISOString(),
    })
    .execute()
  await ctx.audit('ordering.practice_started', { details: { name: person.name } })
  await ctx.live('ordering')
  return practiceStatus(ctx)
}

export async function stopPractice(ctx: Ctx, forUser?: string): Promise<PracticeStatus> {
  const userId = forUser ?? ctx.actor.id ?? ''
  await ctx.lock(`ordering.training:${ctx.branch}`)
  const ended = await ctx.tx
    .updateTable('ordering.training')
    .set({ endedAt: ctx.now.toISOString() })
    .where('branchId', '=', ctx.branch)
    .where('userId', '=', userId)
    .where('endedAt', 'is', null)
    .returning('userName')
    .executeTakeFirst()
  if (ended) {
    await ctx.audit('ordering.practice_stopped', { details: { name: ended.userName } })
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
    .where('status', '=', 'open')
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

/** Once nobody in the branch is practising, whatever was left open is put away. */
export async function clearPracticeOrders(ctx: Ctx): Promise<void> {
  if (await running(ctx).executeTakeFirst()) return
  const open = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where('practice', '=', true)
    .where('status', '=', 'open')
    .execute()
  await discardPractice(
    ctx,
    open.map((o) => o.id),
  )
}
