import type { BodyOf, identityApi, ResponseInput } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { can } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { hashToken, newDigits, newToken, verifySecret } from '../../../platform/crypto.ts'
import { withSystem } from '../../../platform/db.ts'
import { AppError, notFound } from '../../../platform/errors.ts'
import type { PublicCtx } from '../../../platform/http.ts'
import { createSession, permissionsOfUser, setSessionCookie } from '../../../platform/session.ts'
import { toDevice } from '../infrastructure/mappers.ts'
import { attempt, clearFailures, forgive } from './guard.ts'

const PAIRING_MINUTES = 15
const DEVICE_YEARS = 5
export const PIN_SESSION_HOURS = 16
const APPROVAL_SECONDS = 120

export async function listDevices(ctx: Ctx) {
  const rows = await ctx.tx
    .selectFrom('identity.device')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('revokedAt', 'is', null)
    .orderBy('createdAt')
    .execute()
  return rows.map(toDevice)
}

/** One paired device of the company, for modules that devices sign in to. Null once disconnected. */
export async function getDevice(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .selectFrom('identity.device')
    .selectAll()
    .where('id', '=', id)
    .where('revokedAt', 'is', null)
    .executeTakeFirst()
  return row ? toDevice(row) : null
}

export async function createDevice(ctx: Ctx, input: BodyOf<typeof identityApi.createDevice>) {
  const pairingCode = newDigits(8)
  const expiresAt = new Date(ctx.now.getTime() + PAIRING_MINUTES * 60_000).toISOString()
  const row = await ctx.tx
    .insertInto('identity.device')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      ...input,
      pairingCodeHash: hashToken(pairingCode),
      pairingExpiresAt: expiresAt,
    })
    .returningAll()
    .executeTakeFirstOrThrow()
  await ctx.audit('identity.device_added', { entity: 'device', entityId: row.id, details: { ...input } })
  return { device: toDevice(row), pairingCode, expiresAt }
}

export async function revokeDevice(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .updateTable('identity.device')
    .set({ revokedAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .returning('name')
    .executeTakeFirst()
  if (!row) throw notFound('Device')
  await ctx.audit('identity.device_revoked', { entity: 'device', entityId: id, details: row })
  // Its open lines to the server are closed, and a screen that is running shows that it is no longer connected.
  await ctx.live('device.ended', { id })
  return { ok: true as const }
}

/** For a screen that froze or shows something old. What was typed and not sent stays on it. */
export async function restartScreen(ctx: Ctx, id: string) {
  const device = await ctx.tx
    .selectFrom('identity.device')
    .select('name')
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .where('revokedAt', 'is', null)
    .executeTakeFirst()
  if (!device) throw notFound('Device')
  await ctx.live('screen.restart', { id })
  await ctx.audit('identity.screen_restarted', { entity: 'device', entityId: id, details: device })
  return { ok: true as const }
}

/** The code is single-use and short-lived. Guesses are limited per address. */
export async function pairDevice(ctx: PublicCtx, code: string) {
  const { db, side } = ctx.services
  const subject = `pair:${ctx.request.ip}`
  await attempt(side, [{ subject, day: 100 }], ctx.now)
  const device = await withSystem(db, (tx) =>
    tx
      .updateTable('identity.device')
      .set({ pairedAt: ctx.now.toISOString(), pairingCodeHash: null, pairingExpiresAt: null })
      .where('pairingCodeHash', '=', hashToken(code))
      .where('pairingExpiresAt', '>', ctx.now.toISOString())
      .where('revokedAt', 'is', null)
      .returningAll()
      .executeTakeFirst(),
  )
  if (!device) {
    throw new AppError(401, 'wrong_code', 'This code is not right or has expired')
  }
  await clearFailures(side, subject)
  const expiresAt = new Date(ctx.now.getTime() + DEVICE_YEARS * 365 * 86_400_000)
  const deviceToken = await withSystem(db, (tx) =>
    createSession(tx, {
      id: newId(ctx.now.getTime()),
      companyId: device.companyId,
      kind: 'device',
      subjectId: device.id,
      expiresAt,
    }),
  )
  setSessionCookie(ctx.reply, 'device', deviceToken, expiresAt, ctx.request.protocol === 'https')
  return { deviceToken, device: toDevice(device) }
}

/** People with a PIN who may work in this device's branch. */
export const deviceStaff = (ctx: Ctx) => staffAt(ctx, { withPin: true })

/** People who may sign in on this device. */
export async function staffAt(ctx: Ctx, only: { withPin?: boolean } = {}) {
  const branchId = ctx.actor.homeBranchId
  // A bridge or a guest display is not a place to sign in: its token must not open a list of people to guess at.
  const device = await ctx.tx
    .selectFrom('identity.device')
    .select('kind')
    .where('id', '=', ctx.actor.deviceId)
    .executeTakeFirst()
  if (['bridge', 'customer_display', 'menu_board'].includes(device?.kind ?? '')) return []
  return ctx.tx
    .selectFrom('identity.appUser as u')
    .select(['u.id', 'u.name', 'u.nameAr'])
    .$if(only.withPin === true, (q) => q.where('u.pinHash', 'is not', null))
    .where('u.status', '=', 'active')
    .where('u.deletedAt', 'is', null)
    .where((eb) =>
      eb.exists(
        eb
          .selectFrom('identity.userRole as r')
          .select('r.id')
          .whereRef('r.userId', '=', 'u.id')
          .where((e) => e.or([e('r.branchId', 'is', null), e('r.branchId', '=', branchId)])),
      ),
    )
    .orderBy('u.name')
    .execute()
}

export async function pinLogin(
  ctx: Ctx,
  input: BodyOf<typeof identityApi.pinLogin>,
  http: { request: PublicCtx['request']; reply: PublicCtx['reply'] },
): Promise<ResponseInput<typeof identityApi.pinLogin>> {
  const { side } = ctx.services
  const subject = `pin:${input.userId}`
  await attempt(side, [{ subject, day: 30 }], ctx.now)
  const allowed = (await deviceStaff(ctx)).some((u) => u.id === input.userId)
  const user = allowed
    ? await ctx.tx
        .selectFrom('identity.appUser')
        .select('pinHash')
        .where('id', '=', input.userId)
        .executeTakeFirst()
    : undefined
  if (!user || !(await verifySecret(input.pin, user.pinHash))) {
    throw new AppError(401, 'wrong_pin', 'Wrong PIN')
  }
  await clearFailures(side, subject)
  const expiresAt = new Date(ctx.now.getTime() + PIN_SESSION_HOURS * 3_600_000)
  const token = await createSession(ctx.tx, {
    id: ctx.newId(),
    companyId: ctx.companyId,
    kind: 'user',
    subjectId: input.userId,
    deviceId: ctx.actor.deviceId,
    expiresAt,
  })
  setSessionCookie(http.reply, 'user', token, expiresAt, http.request.protocol === 'https')
  return { token, expiresAt: expiresAt.toISOString() }
}

/**
 * Whose PIN this is, among the people who hold the right in the branch. Guesses are counted, per person asking and
 * per device, and a right one is not held against them.
 */
export async function pinHolder(
  ctx: Ctx,
  pin: string,
  permission: Parameters<typeof can>[1],
  branchId: string | null,
): Promise<{ id: string; name: string } | null> {
  const { side } = ctx.services
  // Not by session: signing in again must not give a fresh set of guesses at a manager's PIN.
  const tries = await attempt(
    side,
    [
      { subject: `approve:person:${ctx.actor.id}`, day: 30 },
      ...(ctx.actor.deviceId ? [{ subject: `approve:device:${ctx.actor.deviceId}`, day: 100 }] : []),
    ],
    ctx.now,
  )
  const people = await ctx.tx
    .selectFrom('identity.appUser')
    .select(['id', 'name', 'pinHash'])
    .where('pinHash', 'is not', null)
    .where('status', '=', 'active')
    .where('deletedAt', 'is', null)
    .execute()
  for (const person of people) {
    if (
      !can(
        { ...ctx.actor, kind: 'user', ...(await permissionsOfUser(ctx.tx, person.id)) },
        permission,
        branchId,
      )
    )
      continue
    if (!(await verifySecret(pin, person.pinHash))) continue
    await forgive(side, tries)
    return { id: person.id, name: person.name }
  }
  return null
}

/** Checks a manager's PIN and returns a token that allows one action once. */
export async function approve(ctx: Ctx, input: BodyOf<typeof identityApi.approve>) {
  const permission = input.permission as Parameters<typeof can>[1]
  const branchId = input.branchId ?? ctx.actor.homeBranchId
  const person = await pinHolder(ctx, input.pin, permission, branchId)
  if (!person) throw new AppError(403, 'not_approved', 'This PIN cannot approve this action')
  const approvalToken = newToken()
  await ctx.tx
    .insertInto('identity.approval')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: branchId ?? null,
      permission,
      approverId: person.id,
      requestedBy: ctx.actor.id,
      tokenHash: hashToken(approvalToken),
      expiresAt: new Date(ctx.now.getTime() + APPROVAL_SECONDS * 1_000).toISOString(),
    })
    .execute()
  return { approvalToken, approverName: person.name }
}
