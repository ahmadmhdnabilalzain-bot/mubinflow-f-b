import type { BodyOf, GuestReceipt, guestOrderingApi } from '@mubinflow/contracts'
import { normalisePhone } from '@mubinflow/core'
import type { Ctx } from '../../../../platform/context.ts'
import { conflict, invalid } from '../../../../platform/errors.ts'
import type { PublicCtx } from '../../../../platform/http.ts'
import { receiptDocument } from '../../../tax/index.ts'
import { canReceiveCode, LIMITS } from '../../domain/guest.ts'
import { guestLinkSender } from '../../infrastructure/receipts.ts'
import { guestBrand, lookOf } from './brand.ts'
import { linkToken, withLink } from './links.ts'
import { type Answer, notRatedYet, receiptNames, recordRating, visitOver } from './rating.ts'

export const receiptToken = (ctx: Ctx, invoiceId: string): Promise<string> =>
  linkToken(ctx, 'receipt', invoiceId)

const withReceipt = <T>(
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
      canRate:
        (await hadTheirFood(inside, invoiceId)) &&
        (await notRatedYet(inside, await receiptNames(inside, invoiceId))),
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
    const send = await guestLinkSender(inside, 'receipt')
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
      kind: 'receipt',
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
    return recordRating(inside, await receiptNames(inside, invoiceId), answer, {
      guestId: order?.guestId ?? null,
      invoiceId,
      source: 'receipt',
    })
  })
}
