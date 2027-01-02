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

export type LinkPurpose = 'receipt' | 'bill'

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
  const missing = () => notFound(purpose === 'bill' ? 'Bill' : 'Receipt')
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
