import { timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { SYSTEM_ACTOR } from '../../../../platform/actor.ts'
import type { Ctx } from '../../../../platform/context.ts'
import { notFound } from '../../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../../platform/http.ts'

/** Private links a guest is given. Only somebody who has one can open what it names. */

// The link stays under a hundred characters, which is what an address segment may have.
const pack = (id: string) => Buffer.from(id.replaceAll('-', ''), 'hex').toString('base64url')
const unpack = (part: string) => {
  const hex = Buffer.from(part, 'base64url').toString('hex')
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
}

export type LinkPurpose = 'receipt' | 'bill' | 'pay'

const macOf = async (ctx: Ctx, purpose: LinkPurpose, id: string) => {
  const hash = await ctx.keyedHash(`ordering.${purpose}:${ctx.branch}:${id}`)
  return Buffer.from(hash.slice(0, 32), 'hex').toString('base64url')
}

export async function linkToken(ctx: Ctx, purpose: LinkPurpose, id: string): Promise<string> {
  return [pack(ctx.companyId), pack(ctx.branch), pack(id), await macOf(ctx, purpose, id)].join('.')
}

/** Runs work where a link points, once the link has proved itself. */
export async function withLink<T>(
  ctx: PublicCtx,
  purpose: LinkPurpose,
  token: string,
  work: (inside: Ctx, id: string) => Promise<T>,
): Promise<T> {
  const missing = () => notFound({ bill: 'Bill', receipt: 'Receipt', pay: 'Link' }[purpose])
  const parts = token.split('.')
  const [companyId = '', branchId = '', id = ''] = parts.slice(0, 3).map(unpack)
  const mac = parts[3] ?? ''
  if (parts.length !== 4 || ![companyId, branchId, id].every((x) => z.uuid().safeParse(x).success)) {
    throw missing()
  }
  return runAs(ctx.services, { companyId, branchId, actor: SYSTEM_ACTOR }, async (inside) => {
    // A made-up company has no key: then there is nothing behind the link either.
    const expected = Buffer.from(await macOf(inside, purpose, id).catch(() => ''))
    const given = Buffer.from(mac)
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) throw missing()
    return work(inside, id)
  })
}

/** How long the code on a bill opens it. A code from yesterday asks the guest to see the staff. */
export const PAY_LINK_HOURS = 24

/**
 * The link behind the QR code of one bill (a check, not a whole order): one part longer than an order's link, so the
 * two are never taken for each other. `until` counts minutes since 1970 and is inside the signature.
 */
export async function checkPayToken(ctx: Ctx, checkId: string): Promise<{ token: string; until: string }> {
  // On the hour, so that the code a screen shows does not change every minute.
  const until = Math.ceil((ctx.now.getTime() / 60_000 + PAY_LINK_HOURS * 60) / 60) * 60
  const token = [
    pack(ctx.companyId),
    pack(ctx.branch),
    pack(checkId),
    until.toString(36),
    await macOf(ctx, 'pay', `${checkId}:${until}`),
  ].join('.')
  return { token, until: new Date(until * 60_000).toISOString() }
}

export const isCheckPayToken = (token: string) => token.split('.').length === 5

/** Runs work where the code of one bill points. `until` is when the code stops paying, as an ISO time. */
export async function withCheckPayLink<T>(
  ctx: PublicCtx,
  token: string,
  work: (inside: Ctx, checkId: string, link: { until: string; old: boolean }) => Promise<T>,
): Promise<T> {
  const missing = () => notFound('Bill')
  const parts = token.split('.')
  const [companyId = '', branchId = '', checkId = ''] = parts.slice(0, 3).map(unpack)
  const until = Number.parseInt(parts[3] ?? '', 36)
  if (
    !Number.isFinite(until) ||
    ![companyId, branchId, checkId].every((x) => z.uuid().safeParse(x).success)
  ) {
    throw missing()
  }
  return runAs(ctx.services, { companyId, branchId, actor: SYSTEM_ACTOR }, async (inside) => {
    const expected = Buffer.from(await macOf(inside, 'pay', `${checkId}:${until}`).catch(() => ''))
    const given = Buffer.from(parts[4] ?? '')
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) throw missing()
    const at = new Date(until * 60_000)
    return work(inside, checkId, { until: at.toISOString(), old: at <= inside.now })
  })
}

/** A link that says who its holder is, for a while. Sent only to the guest's own number. */
export async function guestPass(ctx: Ctx, guestId: string, minutes: number): Promise<string> {
  const until = Math.floor(ctx.now.getTime() / 60_000) + minutes
  return [pack(guestId), until.toString(36), await passMac(ctx, guestId, until)].join('.')
}

const passMac = async (ctx: Ctx, guestId: string, until: number) => {
  const hash = await ctx.keyedHash(`ordering.guest_pass:${ctx.branch}:${guestId}:${until}`)
  return Buffer.from(hash.slice(0, 32), 'hex').toString('base64url')
}

/** Whose link this is, or null when it is made up or too old. */
export async function readGuestPass(ctx: Ctx, pass: string): Promise<string | null> {
  const [who = '', when = '', mac = ''] = pass.split('.')
  const guestId = unpack(who)
  const until = Number.parseInt(when, 36)
  if (!z.uuid().safeParse(guestId).success || !(until * 60_000 > ctx.now.getTime())) return null
  const expected = Buffer.from(await passMac(ctx, guestId, until))
  const given = Buffer.from(mac)
  return expected.length === given.length && timingSafeEqual(expected, given) ? guestId : null
}
