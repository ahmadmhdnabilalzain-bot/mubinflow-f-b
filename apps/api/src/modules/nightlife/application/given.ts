import type { Order } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict } from '../../../platform/errors.ts'
import { listNames } from '../../identity/index.ts'
import { type Gift, isPractising } from '../../ordering/index.ts'
import { ownDiscountFils } from './follow-sums.ts'
import { lockLimit, usedBy } from './limit.ts'
import { isNightVenue, readSettings, tradingDay } from './shared.ts'

/*
 * Everything given away counts against the nightly limit of whoever allowed it, whichever button it was: a comp, a
 * drink token, a discount or a price brought down.
 */

const rowsOf = (ctx: Ctx, key: string) =>
  ctx.tx
    .selectFrom('nightlife.comp')
    .select(['id', 'valueFils', 'userId', 'businessDate'])
    .where('branchId', '=', ctx.branch)
    .where('kind', '=', 'discount')
    .where('sourceId', '=', key)
    .forUpdate()
    .executeTakeFirst()

export async function noteGiven(ctx: Ctx, gift: Gift): Promise<void> {
  // Somebody practising gives nothing away.
  if (!(await isNightVenue(ctx)) || (await isPractising(ctx))) return
  const before = await rowsOf(ctx, gift.key)
  const valueFils = Number(before?.valueFils ?? 0) + gift.deltaFils
  if (valueFils <= 0) return takeBack(ctx, gift.key)
  // Whoever let it happen: the manager who approved it, else the person at the screen.
  const userId = ctx.approvedBy ?? ctx.actor.id
  const day = await tradingDay(ctx)
  await lockLimit(ctx, day, userId)
  if (gift.deltaFils > 0) {
    const { compLimitFils } = await readSettings(ctx)
    const used = await usedBy(ctx, day, userId)
    if (used + gift.deltaFils > compLimitFils) {
      throw conflict('comp_limit', 'This is more than what may be given away tonight', {
        leftFils: Math.max(0, compLimitFils - used),
      })
    }
  }
  if (before) {
    await ctx.tx.updateTable('nightlife.comp').set({ valueFils }).where('id', '=', before.id).execute()
  } else {
    await ctx.tx
      .insertInto('nightlife.comp')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        businessDate: day,
        kind: 'discount',
        sourceId: gift.key,
        orderId: gift.orderId,
        valueFils,
        userId,
        userName: await nameOf(ctx, userId),
        at: ctx.now.toISOString(),
      })
      .execute()
  }
  await ctx.live('nightlife')
}

export async function takeBack(ctx: Ctx, key: string): Promise<void> {
  await ctx.tx
    .deleteFrom('nightlife.comp')
    .where('branchId', '=', ctx.branch)
    .where('kind', '=', 'discount')
    .where('sourceId', '=', key)
    .execute()
}

async function nameOf(ctx: Ctx, userId: string | null): Promise<string> {
  if (userId === ctx.actor.id) return ctx.actor.name
  return (await listNames(ctx)).find((p) => p.id === userId)?.name ?? ctx.actor.name
}

/** A discount on the whole bill also covers what is ordered after it, so its worth is worked out again. */
export async function followGiven(ctx: Ctx, orderId: string, view: () => Promise<Order>): Promise<void> {
  const rows = await ctx.tx
    .selectFrom('nightlife.comp')
    .select(['id', 'sourceId', 'valueFils'])
    .where('branchId', '=', ctx.branch)
    .where('orderId', '=', orderId)
    .where('kind', '=', 'discount')
    .execute()
  if (rows.length === 0) return
  const order = await view()
  for (const row of rows) {
    const rule = order.discounts.find((d) => d.id === row.sourceId)
    if (!rule || rule.lineId !== null) continue
    const gross = order.lines
      .filter((l) => l.state === 'sent' || l.state === 'draft')
      .reduce((sum, l) => sum + l.grossFils - ownDiscountFils(order, l.id), 0)
    const valueFils =
      rule.kind === 'free'
        ? gross
        : rule.kind === 'percent'
          ? Math.round((gross * Math.min(rule.value, 10_000)) / 10_000)
          : Math.min(rule.value, gross)
    if (valueFils !== Number(row.valueFils)) {
      await ctx.tx.updateTable('nightlife.comp').set({ valueFils }).where('id', '=', row.id).execute()
    }
  }
}
