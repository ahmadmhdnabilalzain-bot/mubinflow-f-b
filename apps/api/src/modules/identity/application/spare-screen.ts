import type { Ctx } from '../../../platform/context.ts'
import type { PublicCtx } from '../../../platform/http.ts'
import { createSession, setSessionCookie } from '../../../platform/session.ts'

/** The browser in a person's hand, made into a screen of this branch without a pairing code from the office. */

const DEVICE_YEARS = 1
const PIN_SESSION_HOURS = 12

/** Registers the asking browser as a till and signs its person in on it, as a PIN would. */
export async function pairHere(
  ctx: Ctx,
  http: { request: PublicCtx['request']; reply: PublicCtx['reply'] },
  name: string,
): Promise<{ deviceId: string; token: string; deviceToken: string }> {
  const device = await ctx.tx
    .insertInto('identity.device')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      name,
      kind: 'till',
      pairedAt: ctx.now.toISOString(),
    })
    .returning('id')
    .executeTakeFirstOrThrow()
  const session = async (kind: 'device' | 'user', subjectId: string, hours: number) => {
    const expiresAt = new Date(ctx.now.getTime() + hours * 3_600_000)
    const token = await createSession(ctx.tx, {
      id: ctx.newId(),
      companyId: ctx.companyId,
      kind,
      subjectId,
      ...(kind === 'user' ? { deviceId: device.id } : {}),
      expiresAt,
    })
    setSessionCookie(http.reply, kind, token, expiresAt, http.request.protocol === 'https')
    return token
  }
  await ctx.audit('identity.device_added', {
    entity: 'device',
    entityId: device.id,
    details: { name, kind: 'till' },
  })
  return {
    deviceId: device.id,
    deviceToken: await session('device', device.id, DEVICE_YEARS * 365 * 24),
    token: await session('user', ctx.actor.id ?? '', PIN_SESSION_HOURS),
  }
}

/** A waiter's screen stands in as a till for a while, and is a waiter's screen again. */
export async function setScreenKind(ctx: Ctx, deviceId: string, kind: 'till' | 'waiter'): Promise<void> {
  await ctx.tx
    .updateTable('identity.device')
    .set({ kind })
    .where('id', '=', deviceId)
    .where('branchId', '=', ctx.branch)
    .execute()
  await ctx.audit('identity.device_kind_changed', { entity: 'device', entityId: deviceId, details: { kind } })
}
