import type { PrintRoute, ReplaceableDevice } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { AppError, invalid, notFound } from '../../../platform/errors.ts'
import { listDevices, pinHolder, revokeDevice } from '../../identity/index.ts'
import { takeOverUnsent } from '../../ordering/index.ts'
import { type PeripheralRow, rowsOfBranch } from './hardware.ts'

/**
 * A spare till takes the place of one that broke: whatever was set up for the old one works from the new one, and the
 * old one is disconnected at once. A lost or stolen till must not go on selling, and a mended one is paired afresh.
 */

const routesOf = (row: PeripheralRow) => row.routes as PrintRoute[]

export const isFor = (row: PeripheralRow, deviceId: string) =>
  row.tillId === deviceId || routesOf(row).some((route) => route.tillIds.includes(deviceId))

const working = async (ctx: Ctx) =>
  (await listDevices(ctx)).filter((d) => d.pairedAt && (d.kind === 'till' || d.kind === 'waiter'))

/** Points what is set up for one till at another: the routes of printers, and the till of a drawer or terminal. */
export async function moveHardware(ctx: Ctx, rows: readonly PeripheralRow[], from: string, to: string) {
  for (const row of rows) {
    const routes = routesOf(row).map((route) =>
      route.tillIds.includes(from)
        ? { ...route, tillIds: [...new Set(route.tillIds.map((id) => (id === from ? to : id)))] }
        : route,
    )
    await ctx.tx
      .updateTable('devices.peripheral')
      .set({ tillId: row.tillId === from ? to : row.tillId, routes: json(routes) })
      .where('id', '=', row.id)
      .execute()
  }
}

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

const AGAIN_MS = 10 * 60_000

/** The same till taken over twice within minutes, or the one that has just taken over: something is not right. */
async function justTakenOver(ctx: Ctx, from: { id: string; name: string }): Promise<boolean> {
  const row = await ctx.tx
    .selectFrom('devices.takeOver')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where('at', '>', new Date(ctx.now.getTime() - AGAIN_MS).toISOString())
    .where((eb) =>
      eb.or([eb('fromDevice', '=', from.id), eb('fromName', '=', from.name), eb('toDevice', '=', from.id)]),
    )
    .executeTakeFirst()
  return row !== undefined
}

/**
 * Ending a till asks for the PIN of somebody who takes money, so that it still works on a busy night without a
 * manager, and for a manager's if that till was taken over a moment ago. Returns whose yes it was.
 */
async function confirmed(ctx: Ctx, from: { id: string; name: string }, pin: string | undefined) {
  const again = await justTakenOver(ctx, from)
  const person = pin
    ? await pinHolder(ctx, pin, again ? 'identity.manage_devices' : 'payments.take', ctx.branch)
    : null
  if (person) return person.name
  throw new AppError(
    403,
    again ? 'take_over_manager' : 'take_over_pin',
    again
      ? 'This till was taken over a moment ago. A manager has to type their PIN'
      : 'Type the PIN of somebody who may take money',
  )
}

export async function takeOverDevice(
  ctx: Ctx,
  input: { deviceId: string; holder: string; pin?: string | undefined },
) {
  await ctx.lock('devices.take_over')
  const devices = await working(ctx)
  const from = devices.find((d) => d.id === input.deviceId)
  if (!from) throw notFound('Till')
  // Money goes through a till, so ending one is for whoever takes money.
  if (from.kind === 'till') ctx.require('payments.take')
  const to = devices.find((d) => d.id === ctx.actor.deviceId)
  const theirs = (await rowsOfBranch(ctx)).filter((r) => isFor(r, from.id))
  // Hardware left on a disconnected till would print nowhere.
  if (!to || to.id === from.id || (theirs.length > 0 && to.kind !== 'till')) {
    throw invalid('take_over_on_a_till', 'Do this on the till that takes over, not in the office')
  }
  const confirmedBy = from.kind === 'till' ? await confirmed(ctx, from, input.pin) : ctx.actor.name
  await moveHardware(ctx, theirs, from.id, to.id)
  const moved = theirs.map((r) => r.name)
  const baskets = await takeOverUnsent(ctx, { deviceId: from.id, holder: input.holder })
  await revokeDevice(ctx, from.id)
  const id = ctx.newId()
  await ctx.tx
    .insertInto('devices.takeOver')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      fromDevice: from.id,
      fromName: from.name,
      toDevice: to.id,
      at: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('devices.till_taken_over', {
    entity: 'device',
    entityId: from.id,
    details: { from: from.name, to: to.name, hardware: moved, confirmedBy },
  })
  // The manager hears of it wherever they are: who did it, when, and which device was signed out.
  await ctx.notify({
    kind: 'devices.till_taken_over',
    severity: 'warning',
    permission: 'identity.manage_devices',
    params: { who: confirmedBy, device: from.name, by: to.name },
    link: '/settings/devices',
    dedupeKey: `devices.taken_over:${id}`,
  })
  await ctx.live('devices')
  return { moved, baskets }
}
