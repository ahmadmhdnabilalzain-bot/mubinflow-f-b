import { timingSafeEqual } from 'node:crypto'
import type { GuestReceipt } from '@mubinflow/contracts'
import { z } from 'zod'
import { SYSTEM_ACTOR } from '../../../../platform/actor.ts'
import type { Ctx } from '../../../../platform/context.ts'
import { notFound } from '../../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../../platform/http.ts'
import { listBrands } from '../../../identity/index.ts'
import { receiptDocument } from '../../../tax/index.ts'

// The link stays under a hundred characters, which is what an address segment may have.
const pack = (id: string) => Buffer.from(id.replaceAll('-', ''), 'hex').toString('base64url')
const unpack = (part: string) => {
  const hex = Buffer.from(part, 'base64url').toString('hex')
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
}

const macOf = async (ctx: Ctx, invoiceId: string) => {
  const hash = await ctx.keyedHash(`ordering.receipt:${ctx.branch}:${invoiceId}`)
  return Buffer.from(hash.slice(0, 32), 'hex').toString('base64url')
}

/** The secret part of a receipt's link. Only somebody who was given it can read the receipt. */
export async function receiptToken(ctx: Ctx, invoiceId: string): Promise<string> {
  return [pack(ctx.companyId), pack(ctx.branch), pack(invoiceId), await macOf(ctx, invoiceId)].join('.')
}

export async function receiptByLink(ctx: PublicCtx, token: string): Promise<GuestReceipt> {
  const parts = token.split('.')
  const [companyId = '', branchId = '', invoiceId = ''] = parts.slice(0, 3).map(unpack)
  const mac = parts[3] ?? ''
  if (parts.length !== 4 || ![companyId, branchId, invoiceId].every((id) => z.uuid().safeParse(id).success)) {
    throw notFound('Receipt')
  }
  return runAs(ctx.services, { companyId, branchId, actor: SYSTEM_ACTOR }, async (inside) => {
    // A made-up company has no key: then there is no receipt either.
    const expected = Buffer.from(await macOf(inside, invoiceId).catch(() => ''))
    const given = Buffer.from(mac)
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) throw notFound('Receipt')
    const [brand] = await listBrands(inside)
    return {
      ...(await receiptDocument(inside, invoiceId)),
      brand: { logoFileId: brand?.logoFileId ?? null, color: brand?.color ?? null },
    }
  })
}
