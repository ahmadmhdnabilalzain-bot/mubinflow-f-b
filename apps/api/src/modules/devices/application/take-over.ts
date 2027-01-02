import type { PrintRoute, ReplaceableDevice } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { listDevices } from '../../identity/index.ts'
import { type PeripheralRow, rowsOfBranch } from './hardware.ts'

/** A spare till takes the place of one that broke: whatever was set up for the old one works from the new one. */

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

export async function takeOverHardware(ctx: Ctx, fromId: string): Promise<{ moved: string[] }> {
  const devices = await working(ctx)
  const from = devices.find((d) => d.id === fromId)
  if (!from) throw notFound('Till')
  const to = devices.find((d) => d.id === ctx.actor.deviceId)
  if (to?.kind !== 'till' || to.id === from.id) {
    throw invalid('take_over_on_a_till', 'Do this on the till that takes over, not in the office')
  }
  await ctx.lock('devices.take_over')
  const moved: string[] = []
  for (const row of (await rowsOfBranch(ctx)).filter((r) => isFor(r, from.id))) {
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
  await ctx.audit('devices.till_taken_over', {
    entity: 'device',
    entityId: from.id,
    details: { from: from.name, to: to.name, hardware: moved },
  })
  await ctx.live('devices')
  return { moved }
}
