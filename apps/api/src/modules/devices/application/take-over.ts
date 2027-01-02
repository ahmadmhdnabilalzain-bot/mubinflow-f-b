import type { PrintRoute, ReplaceableDevice } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { listDevices, revokeDevice } from '../../identity/index.ts'
import { type PeripheralRow, rowsOfBranch } from './hardware.ts'

/**
 * A spare till takes the place of one that broke: whatever was set up for the old one works from the new one, and the
 * old one is disconnected at once. A lost or stolen till must not go on selling, and a mended one is paired afresh.
 */

const routesOf = (row: PeripheralRow) => row.routes as PrintRoute[]

const isFor = (row: PeripheralRow, deviceId: string) =>
  row.tillId === deviceId || routesOf(row).some((route) => route.tillIds.includes(deviceId))

const working = async (ctx: Ctx) =>
  (await listDevices(ctx)).filter((d) => d.pairedAt && (d.kind === 'till' || d.kind === 'waiter'))

export async function replaceable(ctx: Ctx): Promise<ReplaceableDevice[]> {
  const rows = await rowsOfBranch(ctx)
  return (await working(ctx))
    .filter((d) => d.id !== ctx.actor.deviceId)
    .map((d) => ({
      id: d.id,
      name: d.name,
      kind: d.kind,
      hardware: rows.filter((row) => isFor(row, d.id)).map((row) => row.name),
    }))
}

export async function takeOverDevice(ctx: Ctx, fromId: string): Promise<{ moved: string[] }> {
  await ctx.lock('devices.take_over')
  const devices = await working(ctx)
  const from = devices.find((d) => d.id === fromId)
  if (!from) throw notFound('Till')
  // Money goes through a till, so ending one is for whoever takes money.
  if (from.kind === 'till') ctx.require('payments.take')
  const to = devices.find((d) => d.id === ctx.actor.deviceId)
  const theirs = (await rowsOfBranch(ctx)).filter((r) => isFor(r, from.id))
  // Hardware left on a disconnected till would print nowhere.
  if (!to || to.id === from.id || (theirs.length > 0 && to.kind !== 'till')) {
    throw invalid('take_over_on_a_till', 'Do this on the till that takes over, not in the office')
  }
  const moved: string[] = []
  for (const row of theirs) {
    const routes = routesOf(row).map((route) =>
      route.tillIds.includes(from.id)
        ? { ...route, tillIds: [...new Set(route.tillIds.map((id) => (id === from.id ? to.id : id)))] }
        : route,
    )
    await ctx.tx
      .updateTable('devices.peripheral')
      .set({ tillId: row.tillId === from.id ? to.id : row.tillId, routes: json(routes) })
      .where('id', '=', row.id)
      .execute()
    moved.push(row.name)
  }
  await revokeDevice(ctx, from.id)
  await ctx.audit('devices.till_taken_over', {
    entity: 'device',
    entityId: from.id,
    details: { from: from.name, to: to.name, hardware: moved },
  })
  await ctx.live('devices')
  return { moved }
}
