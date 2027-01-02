/** A driver's day: on duty, change to carry, and what trips and hours earned. */
import type { DriverPay } from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { forbidden, notFound } from '../../../platform/errors.ts'
import { getBranch } from '../../identity/index.ts'
import { tipsOfOrders, useDrawer } from '../../payments/index.ts'
import { payFor } from '../domain/rules.ts'

/** The driver, to whoever dispatches or is that driver. */
export async function ownOrDispatched(ctx: Ctx, driverId: string) {
  const driver = await ctx.tx
    .selectFrom('channels.driver')
    .selectAll()
    .where('id', '=', driverId)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!driver) throw notFound('Driver')
  const me = ctx.actor.kind === 'user' && driver.userId === ctx.actor.id
  if (!me && !ctx.can('channels.dispatch')) throw forbidden('channels.dispatch')
  return driver
}

export async function setDuty(ctx: Ctx, driverId: string, on: boolean): Promise<void> {
  await ctx.lock(`channels.duty:${driverId}`)
  await ownOrDispatched(ctx, driverId)
  const open = await ctx.tx
    .selectFrom('channels.driverDuty')
    .select('id')
    .where('driverId', '=', driverId)
    .where('endedAt', 'is', null)
    .executeTakeFirst()
  if (on === Boolean(open)) return
  if (open) {
    await ctx.tx
      .updateTable('channels.driverDuty')
      .set({ endedAt: ctx.now.toISOString() })
      .where('id', '=', open.id)
      .execute()
  } else {
    await ctx.tx
      .insertInto('channels.driverDuty')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        driverId,
        startedAt: ctx.now.toISOString(),
      })
      .execute()
  }
  await ctx.audit('channels.driver_duty', { entity: 'driver', entityId: driverId, details: { on } })
  await ctx.live('channels')
}

export const addFloat = (ctx: Ctx, driverId: string, amountFils: number) =>
  ctx.tx
    .insertInto('channels.driverFloat')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      driverId,
      amountFils,
      takenBy: ctx.actor.kind === 'user' ? ctx.actor.id : null,
      at: ctx.now.toISOString(),
    })
    .execute()

export async function giveFloat(ctx: Ctx, driverId: string, amountFils: number): Promise<void> {
  ctx.require('payments.drawer')
  await ctx.lock(`channels.cash:${driverId}`)
  const driver = await ownOrDispatched(ctx, driverId)
  // Out of the drawer of whoever hands it over, so that their count is right.
  await useDrawer(ctx, { kind: 'pay_out', amountFils, reason: `Float for ${driver.name}` })
  await addFloat(ctx, driverId, amountFils)
  await ctx.audit('channels.float_given', {
    entity: 'driver',
    entityId: driverId,
    details: { name: driver.name, amountFils },
  })
  await ctx.live('channels')
}

export async function driverPay(ctx: Ctx, range: { from: string; to: string }): Promise<DriverPay[]> {
  const { closingHour } = await getBranch(ctx, ctx.branch)
  const dayOf = (at: string) => businessDay(new Date(at), closingHour)
  const inRange = (at: string) => dayOf(at) >= range.from && dayOf(at) <= range.to
  // A day of margin on both sides covers the closing hour and the time zone.
  const from = new Date(Date.parse(range.from) - 2 * 86_400_000).toISOString()
  const drivers = await ctx.tx
    .selectFrom('channels.driver')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .orderBy('name')
    .execute()
  const delivered = await ctx.tx
    .selectFrom('channels.delivery')
    .select(['driverId', 'outAt', 'deliveredAt', 'orderId'])
    .where('branchId', '=', ctx.branch)
    .where('state', '=', 'delivered')
    .where('deliveredAt', '>', from)
    .execute()
  const duty = await ctx.tx
    .selectFrom('channels.driverDuty')
    .select(['driverId', 'startedAt', 'endedAt'])
    .where('branchId', '=', ctx.branch)
    .where('startedAt', '>', from)
    .execute()
  const tips = await tipsOfOrders(
    ctx,
    delivered.map((d) => d.orderId),
  )
  return drivers
    .map((driver) => {
      const own = delivered.filter((d) => d.driverId === driver.id && inRange(d.deliveredAt as string))
      const minutes = duty
        .filter((d) => d.driverId === driver.id && inRange(d.startedAt))
        .reduce(
          (sum, d) =>
            sum + (Date.parse(d.endedAt ?? ctx.now.toISOString()) - Date.parse(d.startedAt)) / 60_000,
          0,
        )
      const trips = new Set(own.map((d) => d.outAt ?? d.deliveredAt)).size
      return {
        driverId: driver.id,
        name: driver.name,
        trips,
        deliveries: own.length,
        minutes: Math.round(minutes),
        ...payFor(trips, Math.round(minutes), driver),
        tipsFils: own.reduce((sum, d) => sum + (tips.get(d.orderId) ?? 0), 0),
      }
    })
    .filter((row) => row.deliveries > 0 || row.minutes > 0)
}
