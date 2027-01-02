import type { LastCallBoard } from '@mubinflow/contracts'
import { localTime } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { alcoholHours } from '../../compliance/index.ts'
import { getBranch } from '../../identity/index.ts'
import { openBillIds, orderView } from '../../ordering/index.ts'
import { lastCall } from '../domain/last-call.ts'
import { readSettings, tradingDay } from './shared.ts'

/*
 * The till already refuses alcohol after the licence's last hour. This is what comes before: the floor is told in
 * time, and ticks off each table as it is told.
 */

async function state(ctx: Ctx) {
  if (!(await getBranch(ctx, ctx.branch)).alcoholLicensed) return null
  const { lastCallMinutes } = await readSettings(ctx)
  return lastCall(localTime(ctx.now), await alcoholHours(ctx), lastCallMinutes)
}

export async function lastCallBoard(ctx: Ctx): Promise<LastCallBoard> {
  const now = await state(ctx)
  if (!now) return null
  if (now.state !== 'last_call') return { ...now, bills: [] }
  const told = await ctx.tx
    .selectFrom('nightlife.lastCallTold')
    .select(['orderId', 'toldByName'])
    .where('branchId', '=', ctx.branch)
    .where('businessDate', '=', await tradingDay(ctx))
    .execute()
  const bills = []
  for (const orderId of await openBillIds(ctx)) {
    const view = await orderView(ctx, orderId)
    bills.push({
      orderId,
      where: view.tableNames.join(', ') || view.customerName || `#${view.number}`,
      toldBy: told.find((x) => x.orderId === orderId)?.toldByName ?? null,
    })
  }
  return { ...now, bills }
}

export async function tellLastCall(ctx: Ctx, orderId: string): Promise<void> {
  // A bill of this branch, or nothing.
  await orderView(ctx, orderId)
  await ctx.tx
    .insertInto('nightlife.lastCallTold')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      businessDate: await tradingDay(ctx),
      orderId,
      toldAt: ctx.now.toISOString(),
      toldByName: ctx.actor.name,
    })
    .onConflict((c) => c.columns(['companyId', 'branchId', 'businessDate', 'orderId']).doNothing())
    .execute()
  await ctx.live('nightlife')
}

/** Once a night, when last orders begin. */
export async function remindLastCall(ctx: Ctx): Promise<void> {
  const now = await state(ctx)
  if (now?.state !== 'last_call') return
  await ctx.notify({
    kind: 'nightlife.last_call',
    severity: 'warning',
    permission: 'nightlife.floor',
    params: { time: now.closesAt },
    link: '/pos/bar',
    dedupeKey: `nightlife.last_call:${ctx.branch}:${await tradingDay(ctx)}`,
  })
  await ctx.live('nightlife')
}
