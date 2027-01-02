import type { BodyOf, guestOrderingApi } from '@mubinflow/contracts'
import type { Ctx } from '../../../../platform/context.ts'
import { conflict } from '../../../../platform/errors.ts'
import type { PublicCtx } from '../../../../platform/http.ts'
import { mailReady, openMail } from '../../../../platform/mail/account.ts'
import { getCompany } from '../../../identity/index.ts'
import { guestBase } from '../web-address.ts'
import { countSend, withReceipt } from './receipt.ts'

/** Takes a request to email the link. It is sent by the server that holds the company's email account. */
export function emailReceiptByLink(
  ctx: PublicCtx,
  token: string,
  input: BodyOf<typeof guestOrderingApi.emailReceipt>,
): Promise<{ ok: true }> {
  return withReceipt(ctx, token, async (inside, invoiceId) => {
    if (!(await mailReady(inside))) {
      throw conflict('messages_unavailable', 'We cannot send messages. Please tell our staff')
    }
    const address = input.email.toLowerCase()
    const hash = await inside.keyedHash(`ordering.receipt_email:${address}`)
    await inside.lock(`ordering.receipt_send:${inside.branch}`)
    // The same receipt to the same address within ten minutes is one message.
    const justAsked = await inside.tx
      .selectFrom('ordering.receiptSend')
      .select('id')
      .where('invoiceId', '=', invoiceId)
      .where('phoneHash', '=', hash)
      .where('at', '>', new Date(inside.now.getTime() - 600_000).toISOString())
      .executeTakeFirst()
    if (justAsked) return { ok: true as const }
    await countSend(inside, invoiceId, hash)
    await inside.tx
      .insertInto('ordering.receiptEmail')
      .values({
        id: inside.newId(),
        companyId: inside.companyId,
        branchId: inside.branch,
        invoiceId,
        addressSealed: await inside.seal(address),
        linkSealed: await inside.seal(`${await guestBase(inside)}/receipt/${token}`),
        language: input.language,
        at: inside.now.toISOString(),
      })
      .execute()
    return { ok: true as const }
  })
}

/** Sends what is waiting, where the email account is. Elsewhere it does nothing. */
export async function sendQueuedReceipts(ctx: Ctx): Promise<void> {
  const mail = await openMail(ctx)
  if (!mail) return
  const due = await ctx.tx
    .selectFrom('ordering.receiptEmail')
    .select(['id', 'addressSealed', 'linkSealed', 'language'])
    .where('status', '=', 'queued')
    .orderBy('at')
    .limit(20)
    .forUpdate()
    .skipLocked()
    .execute()
  if (due.length === 0) return
  const company = (await getCompany(ctx)).name
  for (const row of due) {
    const [to = '', link = ''] = await ctx.unseal([row.addressSealed ?? '', row.linkSealed ?? ''])
    const ar = row.language === 'ar'
    let problem: string | null = null
    try {
      await mail.sender.send({
        to,
        from: mail.from,
        fromName: mail.fromName || company,
        subject: ar ? `إيصالكم من ${company}` : `Your receipt from ${company}`,
        text: ar
          ? `شكرًا لزيارتكم.\n\nإيصالكم هنا:\n${link}\n\n${company}`
          : `Thank you for your visit.\n\nYour receipt is here:\n${link}\n\n${company}`,
      })
    } catch (error) {
      problem = error instanceof Error ? error.message.slice(0, 200) : 'not_sent'
    }
    // The address is a guest's own: it is not kept once it has been used.
    await ctx.tx
      .updateTable('ordering.receiptEmail')
      .set({ status: problem ? 'failed' : 'sent', problem, addressSealed: null, linkSealed: null })
      .where('id', '=', row.id)
      .execute()
  }
}
