import type { CreatePayLink, PayLink, PayLinkPage, PayLinkState } from '@mubinflow/contracts'
import { formatAed } from '@mubinflow/core'
import { sql } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import type { PublicCtx } from '../../../platform/http.ts'
import { getBranch, getCompany } from '../../identity/index.ts'
import { canMessageGuests, sendGuestLink } from '../../inbox/index.ts'
import { houseAccountChoices } from '../../ledger/index.ts'
import { checkForPayment, linkToken, withLink } from '../../ordering/index.ts'
import { otherWays } from './account.ts'
import { lockCheckMoney } from './money.ts'
import { giveUp, onlinePayment, onlinePaymentsOn, startOnlinePayment } from './online.ts'

const HOUR_MS = 3_600_000

const linkRow = (ctx: Ctx, id: string) =>
  ctx.tx.selectFrom('payments.payLink').selectAll().where('id', '=', id).executeTakeFirst()
type LinkRow = NonNullable<Awaited<ReturnType<typeof linkRow>>>

const lockLink = async (ctx: Ctx, id: string): Promise<LinkRow> => {
  await ctx.lock(`payments.pay_link:${id}`)
  const row = await linkRow(ctx, id)
  if (!row || row.branchId !== ctx.branch) throw notFound('Link')
  return row
}

export const payLinkPath = (token: string) => `/pay/${token}`
const addressOf = async (ctx: Ctx, id: string) =>
  `${ctx.services.guestUrl()}${payLinkPath(await linkToken(ctx, 'pay', id))}`

const paidThrough = async (ctx: Ctx, linkId: string): Promise<number> => {
  const { rows } = await sql<{ fils: number }>`
    select coalesce(sum(amount_fils), 0)::int as fils from payments.payment where link_id = ${linkId}
  `.execute(ctx.tx)
  return rows[0]?.fils ?? 0
}

/** What the link still asks for now, and whether anything may be paid on it. */
async function standing(ctx: Ctx, link: LinkRow) {
  const paidFils = await paidThrough(ctx, link.id)
  let remainingFils = Math.max(0, link.amountFils - paidFils)
  let billOpenFils: number | null = null
  let orderNumber: number | null = null
  if (link.purpose === 'check') {
    const check = await checkForPayment(ctx, link.referenceId)
    billOpenFils = check && check.status === 'open' ? check.openFils : 0
    orderNumber = check?.orderNumber ?? null
    // The bill may have been paid another way, or made smaller, since the link was made.
    remainingFils = Math.min(remainingFils, billOpenFils)
  }
  const state: PayLinkState =
    paidFils >= link.amountFils
      ? 'paid'
      : link.withdrawnAt
        ? 'withdrawn'
        : remainingFils === 0
          ? 'closed'
          : link.expiresAt <= ctx.now.toISOString()
            ? 'expired'
            : paidFils > 0
              ? 'part_paid'
              : 'open'
  return { paidFils, remainingFils, billOpenFils, orderNumber, state }
}

const payable = (state: PayLinkState) => state === 'open' || state === 'part_paid'

async function described(ctx: Ctx, link: LinkRow): Promise<PayLink> {
  const { paidFils, state } = await standing(ctx, link)
  return {
    id: link.id,
    purpose: link.purpose as PayLink['purpose'],
    referenceId: link.referenceId,
    amountFils: link.amountFils,
    paidFils,
    state,
    url: await addressOf(ctx, link.id),
    expiresAt: link.expiresAt,
    createdAt: link.createdAt,
    createdBy: link.createdBy,
    sentTo: link.sentTo,
  }
}

/** The links made for one bill, booking or account, the latest first. */
export async function payLinks(ctx: Ctx, referenceId: string): Promise<PayLink[]> {
  const rows = await ctx.tx
    .selectFrom('payments.payLink')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('referenceId', '=', referenceId)
    .orderBy('createdAt', 'desc')
    .orderBy('id', 'desc')
    .limit(20)
    .execute()
  const out: PayLink[] = []
  for (const row of rows) out.push(await described(ctx, row))
  return out
}

/** Makes the link. Sent again with the same number, it is the same link. */
export async function createPayLink(
  ctx: Ctx,
  id: string,
  input: z.output<typeof CreatePayLink>,
): Promise<void> {
  const { purpose, referenceId, amountFils, hours, language } = input
  await ctx.lock(`payments.pay_link:${id}`)
  const before = await linkRow(ctx, id)
  if (before) {
    if (before.referenceId !== referenceId || before.amountFils !== amountFils) {
      throw invalid('payment_reused', 'This payment number was used for something else')
    }
    return
  }
  if (!(await onlinePaymentsOn(ctx))) {
    throw invalid('online_payments_off', 'Online payment is not set up')
  }
  if (purpose === 'check') {
    const check = await checkForPayment(ctx, referenceId)
    if (!check) throw notFound('Check')
    if (check.practice) throw conflict('practice_no_online', 'A practice bill is not paid online')
    if (check.status === 'paid') throw conflict('check_paid', 'This check is already paid')
    if (amountFils > check.openFils) {
      throw conflict('overpayment', `Only ${check.openFils} fils are open on this check`, {
        openFils: check.openFils,
      })
    }
  }
  if (purpose === 'house_account') {
    const accounts = await houseAccountChoices(ctx)
    if (!accounts.some((a) => a.id === referenceId)) throw notFound('Account')
  }
  await ctx.tx
    .insertInto('payments.payLink')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      purpose,
      referenceId,
      amountFils,
      language,
      expiresAt: new Date(ctx.now.getTime() + hours * HOUR_MS).toISOString(),
      createdBy: ctx.actor.name,
      createdAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('payments.link_made', {
    entity: 'pay_link',
    entityId: id,
    details: { purpose, amountFils },
  })
  await ctx.live('payments', { id })
}

/** Writes the link to a phone by WhatsApp, or by text message where the venue has no WhatsApp. */
export async function sendPayLink(ctx: Ctx, id: string, phone: string): Promise<void> {
  const link = await lockLink(ctx, id)
  const { state, remainingFils, orderNumber } = await standing(ctx, link)
  if (!payable(state)) throw conflict('link_closed', 'This link can no longer be paid')
  if (!(await canMessageGuests(ctx, 'payment_link'))) {
    throw invalid('no_message_channel', 'Connect WhatsApp or text messages first, or show the code')
  }
  await sendGuestLink(ctx, {
    kind: 'payment_link',
    phone,
    link: await addressOf(ctx, link.id),
    number: orderNumber === null ? '' : String(orderNumber),
    amount: formatAed(remainingFils),
    language: link.language as 'en' | 'ar',
    // Each press is meant. A second tap of the same second is one message.
    key: `${link.id}:${Math.floor(ctx.now.getTime() / 1000)}`,
  })
  await ctx.tx
    .updateTable('payments.payLink')
    .set({ sentTo: phone.slice(-4), sentAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .execute()
  await ctx.audit('payments.link_sent', { entity: 'pay_link', entityId: id })
  await ctx.live('payments', { id })
}

/** Stops the link, and closes any payment page opened from it. Money already on its way is still taken. */
export async function withdrawPayLink(ctx: Ctx, id: string): Promise<void> {
  const link = await lockLink(ctx, id)
  if (link.withdrawnAt) return
  await ctx.tx
    .updateTable('payments.payLink')
    .set({ withdrawnAt: ctx.now.toISOString(), withdrawnBy: ctx.actor.name })
    .where('id', '=', id)
    .execute()
  if (link.purpose === 'check') await lockCheckMoney(ctx, link.referenceId)
  const waiting = await ctx.tx
    .selectFrom('payments.attempt')
    .selectAll()
    .where('linkId', '=', id)
    .where('state', '=', 'waiting')
    .execute()
  for (const attempt of waiting) await giveUp(ctx, attempt)
  await ctx.audit('payments.link_withdrawn', { entity: 'pay_link', entityId: id })
  await ctx.live('payments', { id })
}

/** Runs work for whoever holds a link, once the link has proved itself, in the branch that made it. */
function atLink<T>(
  ctx: PublicCtx,
  token: string,
  work: (inside: Ctx, link: LinkRow) => Promise<T>,
): Promise<T> {
  return withLink(ctx, 'pay', token, async (inside, id) => work(inside, await lockLink(inside, id)))
}

/** What the page behind a link shows. `payment`: the guest is back from the payment company. */
export function payLinkPage(ctx: PublicCtx, token: string, payment?: string): Promise<PayLinkPage> {
  return atLink(ctx, token, async (c, link) => {
    // Asked at once, so that the page does not say "open" while the money is on its way.
    let confirming = false
    let returned = false
    if (payment) {
      const ours = await c.tx
        .selectFrom('payments.attempt')
        .select('id')
        .where('id', '=', payment)
        .where('linkId', '=', link.id)
        .executeTakeFirst()
      if (ours) {
        const paid = await onlinePayment(c, payment)
        confirming = paid.state === 'waiting'
        returned = paid.returned === true
      }
    }
    const { paidFils, remainingFils, billOpenFils, orderNumber, state } = await standing(c, link)
    const branch = await getBranch(c, c.branch)
    const company = await getCompany(c)
    const ways = payable(state) ? await waysFor(c, link) : []
    return {
      ...(ways.length
        ? { otherWays: ways.map((w) => ({ id: w.id, name: w.name, asksPhone: w.asksPhone ?? false })) }
        : {}),
      venue: company.name,
      branch: branch.name,
      branchAr: branch.nameAr,
      purpose: link.purpose as PayLinkPage['purpose'],
      orderNumber,
      amountFils: link.amountFils,
      paidFils,
      remainingFils: payable(state) ? remainingFils : 0,
      billOpenFils,
      expiresAt: link.expiresAt,
      language: link.language as 'en' | 'ar',
      state,
      confirming,
      ...(returned ? { returned: true } : {}),
    }
  })
}

/** Paying later and the like: for what a guest owes, not for a company settling its account. */
const waysFor = async (ctx: Ctx, link: LinkRow) => (link.purpose === 'house_account' ? [] : otherWays(ctx))

/** Opens the payment company's page for what the link still asks. Pressed twice, it is the same page. */
export function startLinkPayment(
  ctx: PublicCtx,
  token: string,
  language: 'en' | 'ar',
  way: { provider?: string | undefined; phone?: string | undefined } = {},
): Promise<{ payUrl: string }> {
  return atLink(ctx, token, async (c, link) => {
    const { state, remainingFils } = await standing(c, link)
    if (!payable(state)) throw conflict('link_closed', 'This link can no longer be paid')
    const purpose = link.purpose as 'check' | 'deposit' | 'house_account'
    // Only what the page offered: any other company of the venue's is not chosen from outside.
    if (way.provider && !(await waysFor(c, link)).some((w) => w.id === way.provider)) {
      throw conflict('way_refused', 'This way of paying was not accepted. Choose another')
    }
    const { payUrl } = await startOnlinePayment(c, {
      purpose,
      ...(purpose === 'check' ? { checkId: link.referenceId } : {}),
      reference: purpose === 'check' ? link.id : link.referenceId,
      linkId: link.id,
      amountFils: remainingFils,
      tipFils: 0,
      returnPath: payLinkPath(token),
      language,
      ...(way.provider ? { provider: way.provider } : {}),
      ...(way.phone ? { phone: way.phone } : {}),
    })
    return { payUrl }
  })
}
