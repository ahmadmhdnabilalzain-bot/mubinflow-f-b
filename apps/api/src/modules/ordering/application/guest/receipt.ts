import { timingSafeEqual } from 'node:crypto'
import type { BodyOf, GuestReceipt, guestOrderingApi } from '@mubinflow/contracts'
import { normalisePhone } from '@mubinflow/core'
import { z } from 'zod'
import { SYSTEM_ACTOR } from '../../../../platform/actor.ts'
import type { Ctx } from '../../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../../platform/http.ts'
import { receiptDocument } from '../../../tax/index.ts'
import { canReceiveCode, LIMITS } from '../../domain/guest.ts'
import { guestReceiptSender } from '../../infrastructure/receipts.ts'
import { guestBrand, lookOf } from './brand.ts'
import { type Answer, notRatedYet, recordRating, visitOver } from './rating.ts'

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

/** Runs work where a receipt's link points, once the link has proved itself. */
async function withReceipt<T>(
  ctx: PublicCtx,
  token: string,
  work: (inside: Ctx, invoiceId: string) => Promise<T>,
): Promise<T> {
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
    return work(inside, invoiceId)
  })
}

export function receiptByLink(ctx: PublicCtx, token: string): Promise<GuestReceipt> {
  return withReceipt(ctx, token, async (inside, invoiceId) => {
    const document = await receiptDocument(inside, invoiceId)
    const brand = await guestBrand(inside, { itemIds: document.lines.map((l) => l.menuItemId) })
    return {
      ...document,
      brand: lookOf(brand),
      canSend: (await guestReceiptSender(inside)) !== null,
      canRate: (await hadTheirFood(inside, invoiceId)) && (await notRatedYet(inside, invoiceId)),
    }
  })
}

/** Sends the link to a mobile. A few times for one receipt, and not for a crowd of numbers from one branch. */
export function sendReceiptByLink(
  ctx: PublicCtx,
  token: string,
  input: BodyOf<typeof guestOrderingApi.sendReceipt>,
): Promise<{ ok: true }> {
  return withReceipt(ctx, token, async (inside, invoiceId) => {
    const send = await guestReceiptSender(inside)
    if (!send) throw conflict('messages_unavailable', 'We cannot send messages. Please tell our staff')
    const number = normalisePhone(input.phone)
    if (!number) throw invalid('phone_invalid', 'This is not a phone number')
    if (!canReceiveCode(input.phone, number)) throw invalid('mobile_needed', 'Enter a mobile number')
    // One lock for the branch, so that neither limit can be passed by asking many times at once.
    await inside.lock(`ordering.receipt_send:${inside.branch}`)
    const since = new Date(inside.now.getTime() - 3_600_000).toISOString()
    const sent = await inside.tx
      .selectFrom('ordering.receiptSend')
      .select(['invoiceId', 'at'])
      .where('branchId', '=', inside.branch)
      .where((eb) => eb.or([eb('invoiceId', '=', invoiceId), eb('at', '>', since)]))
      .execute()
    if (
      sent.filter((s) => s.invoiceId === invoiceId).length >= LIMITS.sendsPerReceipt ||
      sent.filter((s) => s.at > since).length >= LIMITS.receiptSendsPerBranchHour
    ) {
      throw conflict('receipt_too_often', 'This receipt was sent several times. Please ask our staff')
    }
    const phoneHash = await inside.keyedHash(`ordering.receipt_phone:${number}`)
    await inside.tx
      .insertInto('ordering.receiptSend')
      .values({
        id: inside.newId(),
        companyId: inside.companyId,
        branchId: inside.branch,
        invoiceId,
        phoneHash,
        at: inside.now.toISOString(),
      })
      .execute()
    await send(inside, {
      phone: number,
      link: `${inside.services.guestUrl()}/receipt/${token}`,
      language: input.language,
      // The same receipt to the same number within ten minutes is one message.
      key: `${invoiceId}:${phoneHash}:${Math.floor(inside.now.getTime() / 600_000)}`,
    })
    return { ok: true as const }
  })
}

async function hadTheirFood(ctx: Ctx, invoiceId: string): Promise<boolean> {
  const check = await ctx.tx
    .selectFrom('ordering.guestCheck')
    .select('orderId')
    .where('invoiceId', '=', invoiceId)
    .executeTakeFirst()
  return check ? visitOver(ctx, check.orderId) : true
}

export function rateReceipt(ctx: PublicCtx, token: string, answer: Answer): Promise<{ ok: true }> {
  return withReceipt(ctx, token, async (inside, invoiceId) => {
    if (!(await hadTheirFood(inside, invoiceId))) {
      throw conflict('not_rated_yet', 'Tell us once you have had your food')
    }
    // Who it was, where the order knows: a poor answer is easier to put right with a name.
    const order = await inside.tx
      .selectFrom('ordering.guestCheck as c')
      .innerJoin('ordering.guestOrder as o', 'o.id', 'c.orderId')
      .select('o.guestId')
      .where('c.invoiceId', '=', invoiceId)
      .executeTakeFirst()
    return recordRating(inside, invoiceId, answer, {
      guestId: order?.guestId ?? null,
      invoiceId,
      source: 'receipt',
    })
  })
}
