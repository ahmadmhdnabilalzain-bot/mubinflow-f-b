import type { BodyOf, GuestReceipt, guestOrderingApi } from '@mubinflow/contracts'
import { normalisePhone } from '@mubinflow/core'
import type { Ctx } from '../../../../platform/context.ts'
import { conflict, invalid } from '../../../../platform/errors.ts'
import type { PublicCtx } from '../../../../platform/http.ts'
import { mailReady } from '../../../../platform/mail/account.ts'
import { receiptDocument, refundsOfInvoices } from '../../../tax/index.ts'
import { canReceiveCode, LIMITS } from '../../domain/guest.ts'
import { guestLinkSender } from '../../infrastructure/receipts.ts'
import { guestBase } from '../web-address.ts'
import { guestBrand, lookOf } from './brand.ts'
import { linkToken, withLink } from './links.ts'
import { type Answer, notRatedYet, receiptNames, recordRating, visitOver } from './rating.ts'

export const receiptToken = (ctx: Ctx, invoiceId: string): Promise<string> =>
  linkToken(ctx, 'receipt', invoiceId)

export const withReceipt = <T>(
  ctx: PublicCtx,
  token: string,
  work: (inside: Ctx, invoiceId: string) => Promise<T>,
) => withLink(ctx, 'receipt', token, work)

export function receiptByLink(ctx: PublicCtx, token: string): Promise<GuestReceipt> {
  return withReceipt(ctx, token, async (inside, invoiceId) => {
    const document = await receiptDocument(inside, invoiceId)
    const brand = await guestBrand(inside, { itemIds: document.lines.map((l) => l.menuItemId) })
    return {
      ...document,
      brand: lookOf(brand),
      canSend: (await guestLinkSender(inside, 'receipt')) !== null,
      canEmail: await mailReady(inside),
      refunds: (await refundsOfInvoices(inside, [invoiceId])).map(({ invoiceId: _, ...refund }) => refund),
      canRate:
        (await hadTheirFood(inside, invoiceId)) &&
        (await notRatedYet(inside, await receiptNames(inside, invoiceId))),
    }
  })
}

/** Sends the link to a mobile. */
export function sendReceiptByLink(
  ctx: PublicCtx,
  token: string,
  input: BodyOf<typeof guestOrderingApi.sendReceipt>,
): Promise<{ ok: true }> {
  return withReceipt(ctx, token, async (inside, invoiceId) => {
    const send = await guestLinkSender(inside, 'receipt')
    if (!send) throw conflict('messages_unavailable', 'We cannot send messages. Please tell our staff')
    const number = normalisePhone(input.phone)
    if (!number) throw invalid('phone_invalid', 'This is not a phone number')
    if (!canReceiveCode(input.phone, number)) throw invalid('mobile_needed', 'Enter a mobile number')
    const phoneHash = await inside.keyedHash(`ordering.receipt_phone:${number}`)
    await countSend(inside, invoiceId, phoneHash)
    await send(inside, {
      kind: 'receipt',
      phone: number,
      link: `${await guestBase(inside)}/receipt/${token}`,
      language: input.language,
      // The same receipt to the same number within ten minutes is one message.
      key: `${invoiceId}:${phoneHash}:${Math.floor(inside.now.getTime() / 600_000)}`,
    })
    return { ok: true as const }
  })
}

/**
 * Counts one sending of a receipt, to a phone or an email address, and refuses past the limits: a few for one
 * receipt, and not for a crowd of recipients from one branch.
 */
export async function countSend(ctx: Ctx, invoiceId: string, recipientHash: string): Promise<void> {
  // One lock for the branch, so that neither limit can be passed by asking many times at once.
  await ctx.lock(`ordering.receipt_send:${ctx.branch}`)
  const since = new Date(ctx.now.getTime() - 3_600_000).toISOString()
  const sent = await ctx.tx
    .selectFrom('ordering.receiptSend')
    .select(['invoiceId', 'at'])
    .where('branchId', '=', ctx.branch)
    .where((eb) => eb.or([eb('invoiceId', '=', invoiceId), eb('at', '>', since)]))
    .execute()
  if (
    sent.filter((s) => s.invoiceId === invoiceId).length >= LIMITS.sendsPerReceipt ||
    sent.filter((s) => s.at > since).length >= LIMITS.receiptSendsPerBranchHour
  ) {
    throw conflict('receipt_too_often', 'This receipt was sent several times. Please ask our staff')
  }
  await ctx.tx
    .insertInto('ordering.receiptSend')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      invoiceId,
      phoneHash: recipientHash,
      at: ctx.now.toISOString(),
    })
    .execute()
}

async function hadTheirFood(ctx: Ctx, invoiceId: string): Promise<boolean> {
  const check = await ctx.tx
    .selectFrom('ordering.guestCheck')
    .select('orderId')
    .where('invoiceId', '=', invoiceId)
    .executeTakeFirst()
  return check ? visitOver(ctx, check.orderId) : true
}

export function rateReceipt(
  ctx: PublicCtx,
  token: string,
  answer: Answer,
): Promise<{ ok: true; reviewUrl: string | null }> {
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
    return recordRating(inside, await receiptNames(inside, invoiceId), answer, {
      guestId: order?.guestId ?? null,
      invoiceId,
      source: 'receipt',
    })
  })
}
