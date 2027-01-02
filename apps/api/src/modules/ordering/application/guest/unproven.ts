import { businessDay } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../../platform/context.ts'
import { conflict } from '../../../../platform/errors.ts'
import { servedBefore } from '../../../guests/index.ts'
import { getBranch } from '../../../identity/index.ts'
import { LIMITS } from '../../domain/guest.ts'
import type { Visit } from './visit.ts'

/**
 * The guard of the online shop against made-up orders. A number typed on a web page proves nothing, so orders from
 * numbers nobody vouches for are counted, and only those: a busy evening of real guests is never held back.
 */

/** This phone received a code on this number and entered it, or the venue has served the number before. */
export async function vouchedFor(ctx: Ctx, visit: Visit, phone: string): Promise<boolean> {
  const proven =
    visit.guestId !== null &&
    visit.phoneCodeHash === null &&
    visit.phoneHash === (await ctx.keyedHash(`ordering.phone:${phone}`))
  return proven || servedBefore(ctx, phone)
}

/** Online orders nothing real has happened to yet: staff have not accepted them and no money has arrived. */
const untouched = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('ordering.guestOrder as o')
    .where('o.branchId', '=', ctx.branch)
    .where('o.status', '<>', 'cancelled')
    .where('o.waiterId', 'is', null)
    .where(({ not, exists, selectFrom }) =>
      not(
        exists(
          selectFrom('ordering.guestCheck as c')
            .innerJoin('ordering.checkPayment as p', 'p.checkId', 'c.id')
            .select('p.id')
            .whereRef('c.orderId', '=', 'o.id'),
        ),
      ),
    )
    .select(sql<number>`count(*)::int`.as('count'))

const doubtful = (ctx: Ctx) => untouched(ctx).where('o.unproven', '=', true)

/**
 * How many of them one number has open. Counted for everybody: knowing a regular's number must not be a way round.
 */
export async function openForNumber(ctx: Ctx, phone: string): Promise<number> {
  const { count } = await untouched(ctx)
    .where('o.channel', '=', 'web')
    .where('o.status', '=', 'open')
    .where('o.phone', '=', phone)
    .executeTakeFirstOrThrow()
  return count
}

/**
 * Orders waiting for their money. They take countdown portions and places in the kitchen's day until they are given up,
 * so somebody unproven is turned away once very many wait.
 */
export async function refuseIfManyUnpaid(ctx: Ctx): Promise<void> {
  await ctx.lock(`ordering.shop_orders:${ctx.branch}`)
  const { count } = await untouched(ctx)
    .where('o.channel', '=', 'web')
    .where('o.status', '=', 'open')
    .where('o.payBy', '>', ctx.now.toISOString())
    .executeTakeFirstOrThrow()
  if (count >= LIMITS.unpaidWaiting) {
    throw conflict('shop_busy', 'We cannot take more orders online just now. Please call us')
  }
}

const ago = (ctx: Ctx, hours: number) => new Date(ctx.now.getTime() - hours * 3_600_000).toISOString()

/**
 * Decides about a new order from an unproven number: whether it waits for staff because too many came in this hour.
 * Refuses only when so many already wait unanswered that another would not be looked at either.
 */
export async function judgeUnproven(
  ctx: Ctx,
  shop: { acceptFirst: boolean; unprovenPerHour: number },
): Promise<{ hold: boolean }> {
  // Counted one after the other, so that many sent at once cannot all slip under a limit.
  await ctx.lock(`ordering.shop_orders:${ctx.branch}`)
  const { count: hour } = await doubtful(ctx).where('o.openedAt', '>', ago(ctx, 1)).executeTakeFirstOrThrow()
  const over = hour >= shop.unprovenPerHour
  if (!over && !shop.acceptFirst) return { hold: false }

  const { count: waiting } = await doubtful(ctx)
    // Yesterday's unanswered ones are nobody's business any more.
    .where('o.openedAt', '>', ago(ctx, 12))
    .where(({ exists, selectFrom }) =>
      exists(
        selectFrom('ordering.orderLine as l')
          .select('l.id')
          .whereRef('l.orderId', '=', 'o.id')
          .where('l.state', '=', 'pending'),
      ),
    )
    .executeTakeFirstOrThrow()
  if (waiting >= LIMITS.unprovenWaiting) {
    throw conflict('shop_busy', 'We cannot take more orders online just now. Please call us')
  }
  if (over && !shop.acceptFirst) {
    // Once a day is enough to say why orders have started to wait.
    const day = businessDay(ctx.now, (await getBranch(ctx)).closingHour)
    await ctx.notify({
      kind: 'ordering.shop_holding',
      permission: 'ordering.take_orders',
      params: { count: shop.unprovenPerHour },
      link: '/pos',
      dedupeKey: `ordering.shop_holding:${ctx.branch}:${day}`,
    })
  }
  return { hold: over }
}
