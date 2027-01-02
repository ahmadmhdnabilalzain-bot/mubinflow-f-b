import type { Spare } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { AppError, conflict, invalid, notFound } from '../../../platform/errors.ts'
import type { PublicCtx } from '../../../platform/http.ts'
import { listDevices, pairHere, pinHolder, revokeDevice, setScreenKind } from '../../identity/index.ts'
import { takeOverUnsent } from '../../ordering/index.ts'
import { rowsOfBranch } from './hardware.ts'
import { isFor, moveHardware } from './take-over.ts'

/**
 * A phone or a waiter's screen stands in for a till, by a manager's PIN, and stops being one when the till is back.
 * The broken till stays set up; only its printers, drawer and terminal are elsewhere for the time. A till that is
 * lost or stolen is taken over instead (take-over.ts), which shuts it out.
 */

type Http = { request: PublicCtx['request']; reply: PublicCtx['reply'] }

async function managerSays(ctx: Ctx, pin: string): Promise<string> {
  const person = await pinHolder(ctx, pin, 'identity.manage_devices', ctx.branch)
  if (!person) throw new AppError(403, 'spare_pin', 'A manager has to type their PIN')
  return person.name
}

const openSpares = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('devices.spare')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('endedAt', 'is', null)

export async function spares(ctx: Ctx): Promise<Spare[]> {
  const open = await openSpares(ctx).orderBy('startedAt').execute()
  const devices = await listDevices(ctx)
  const hardware = await rowsOfBranch(ctx)
  return open.map((s) => ({
    id: s.id,
    name: devices.find((d) => d.id === s.deviceId)?.name ?? '',
    for: s.fromName,
    hardware: hardware.filter((h) => (s.moved as string[]).includes(h.id)).map((h) => h.name),
    here: s.deviceId === ctx.actor.deviceId,
  }))
}

export async function becomeSpare(
  ctx: Ctx,
  http: Http,
  input: { deviceId?: string | undefined; holder: string; pin: string },
) {
  await ctx.lock('devices.take_over')
  const devices = await listDevices(ctx)
  const here = devices.find((d) => d.id === ctx.actor.deviceId)
  const from = input.deviceId ? devices.find((d) => d.id === input.deviceId && d.kind === 'till') : undefined
  if (input.deviceId && !from) throw notFound('Till')
  if (from && (await openSpares(ctx).where('fromDevice', '=', from.id).executeTakeFirst())) {
    throw conflict('spare_already', 'Another screen stands in for this till already')
  }
  // A till takes over on the take-over screen; a guest display or a kiosk is no place for money.
  if (here && here.kind !== 'waiter') {
    throw invalid('spare_on_a_till', 'This screen is set up already. Take the till over instead')
  }
  const confirmedBy = await managerSays(ctx, input.pin)
  const name = from ? `Spare for ${from.name}` : `Spare till of ${ctx.actor.name}`
  let tokens = { token: '', deviceToken: '' }
  let deviceId: string
  if (here) {
    deviceId = here.id
    await setScreenKind(ctx, deviceId, 'till')
  } else {
    const paired = await pairHere(ctx, http, name)
    deviceId = paired.deviceId
    tokens = { token: paired.token, deviceToken: paired.deviceToken }
  }
  const theirs = from ? (await rowsOfBranch(ctx)).filter((r) => isFor(r, from.id)) : []
  if (from) await moveHardware(ctx, theirs, from.id, deviceId)
  const baskets = from ? await takeOverUnsent(ctx, { deviceId: from.id, holder: input.holder }) : []
  const id = ctx.newId()
  await ctx.tx
    .insertInto('devices.spare')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      deviceId,
      fromDevice: from?.id ?? null,
      fromName: from?.name ?? null,
      wasKind: here?.kind ?? null,
      moved: json(theirs.map((r) => r.id)),
      startedAt: ctx.now.toISOString(),
    })
    .execute()
  const moved = theirs.map((r) => r.name)
  await ctx.audit('devices.spare_started', {
    entity: 'device',
    entityId: deviceId,
    details: { for: from?.name ?? null, hardware: moved, confirmedBy },
  })
  await ctx.notify({
    kind: 'devices.spare_started',
    severity: 'warning',
    permission: 'identity.manage_devices',
    params: { who: confirmedBy, by: ctx.actor.name, device: from?.name ?? '-' },
    link: '/settings/devices',
    dedupeKey: `devices.spare:${id}`,
  })
  await ctx.live('devices')
  return { ...tokens, moved, baskets }
}

export async function endSpare(ctx: Ctx, id: string, pin: string): Promise<{ moved: string[] }> {
  await ctx.lock('devices.take_over')
  const spare = await openSpares(ctx).where('id', '=', id).executeTakeFirst()
  if (!spare) throw notFound('Spare till')
  const confirmedBy = await managerSays(ctx, pin)
  const ids = spare.moved as string[]
  // Only what was moved to it goes back, and only what is still there: a printer set up elsewhere since stays.
  const theirs = (await rowsOfBranch(ctx)).filter((r) => ids.includes(r.id) && isFor(r, spare.deviceId))
  if (spare.fromDevice) await moveHardware(ctx, theirs, spare.deviceId, spare.fromDevice)
  await ctx.tx
    .updateTable('devices.spare')
    .set({ endedAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .execute()
  if (spare.wasKind === 'waiter') await setScreenKind(ctx, spare.deviceId, 'waiter')
  else await revokeDevice(ctx, spare.deviceId)
  const moved = theirs.map((r) => r.name)
  await ctx.audit('devices.spare_ended', {
    entity: 'device',
    entityId: spare.deviceId,
    details: { for: spare.fromName, hardware: moved, confirmedBy },
  })
  await ctx.live('devices')
  return { moved }
}
