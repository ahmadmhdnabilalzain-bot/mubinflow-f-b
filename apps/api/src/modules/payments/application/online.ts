import type { OnlinePaymentState } from '@mubinflow/contracts'
import { normalisePhone } from '@mubinflow/core'
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { AppError, conflict, invalid, notFound } from '../../../platform/errors.ts'
import { runsThisBranch } from '../../../platform/responsibility.ts'
import { checkForPayment } from '../../ordering/index.ts'
import {
  type CreatedPayment,
  GatewayRefused,
  type GatewayStatus,
  GatewayUnreachable,
} from '../infrastructure/gateway.ts'
import { companyNamed } from '../infrastructure/registry.ts'
import { accountOf, activeAccount, gatewayFor, webhookPath } from './account.ts'
import { type AttemptRow, attemptRow, finish, QR_REFERENCE, received } from './attempts.ts'
import { findPayment, lockCheckMoney, reservedFils } from './money.ts'
import { assertInvoiceable } from './pay.ts'

/** The smallest card payment we send to a company. */
const MINIMUM_ONLINE_FILS = 200
/** How long a payment page stays open. Stripe asks for at least 30 minutes. */
const PAGE_MINUTES = 31
/** More payment pages than this open on one bill is somebody trying to block it. */
const MOST_OPEN_PAGES = 10
/** When a gateway cannot be asked for this long, a person is told. */
const UNREACHABLE_AFTER_MINUTES = 10
/** How often the gateway is asked while somebody waits on a screen. */
const ASK_EVERY_SECONDS = 3

export interface OnlinePaymentRequest {
  purpose: 'check' | 'deposit' | 'gift_card' | 'house_account'
  /** For purpose check. */
  checkId?: string
  /**
   * The reservation, card or account the money is for. For a check: who is paying, such as the guest's session, so
   * that the same person pressing Pay again gets the same page.
   */
  reference?: string
  /** Towards the bill, without the tip. */
  amountFils: number
  tipFils: number
  /** The payment link this is paid through. */
  linkId?: string
  /** Where the guest comes back to, starting with "/". "payment=<id>" is added to it. */
  returnPath: string
  language: 'en' | 'ar'
  /** Another company that is on beside the card one, such as pay later. */
  provider?: string
  /** The guest's mobile number, for the companies that ask for it. */
  phone?: string
}

export interface OnlinePaymentStatus {
  state: OnlinePaymentState
  amountFils: number
  tipFils: number
  /** Once the check is paid in full. */
  invoiceId?: string
  checkId?: string
}

export const payPagePath = (attemptId: string) => `/api/payments/pay-page/${attemptId}`
export const returnPath = (attemptId: string) => `/api/payments/return/${attemptId}`

export const withParam = (path: string, param: string) => `${path}${path.includes('?') ? '&' : '?'}${param}`

/** The page already opened for this, when it still fits. One that no longer fits is closed. */
async function samePage(
  ctx: Ctx,
  reference: string | null,
  amountFils: number,
  tipFils: number,
  checkId: string | null,
  provider: string,
  linkId: string | null,
): Promise<{ paymentId: string; payUrl: string } | null> {
  if (!reference) return null
  const before = await ctx.tx
    .selectFrom('payments.attempt')
    .selectAll()
    .where('checkId', checkId ? '=' : 'is', checkId)
    .where('method', '=', 'online')
    .where('reference', '=', reference)
    // A page opened from a link counts towards that link, and no other page does.
    .where('linkId', linkId ? '=' : 'is', linkId)
    .where('state', '=', 'waiting')
    .orderBy('startedAt', 'desc')
    .executeTakeFirst()
  if (!before?.payUrl) return null
  const page = { paymentId: before.id, payUrl: before.payUrl }
  const same = before.amountFils === amountFils && before.tipFils === tipFils && before.provider === provider
  if (same && before.expiresAt && before.expiresAt > ctx.now.toISOString()) return page
  // Only the server in charge may close a page: closing it can find the money and write it down. Elsewhere it may
  // have been paid already, so no second page is offered until that server has said.
  if (!(await runsThisBranch(ctx))) {
    throw conflict('payment_waiting', 'Your earlier payment is still being confirmed. Try again later')
  }
  // They changed their mind: the old page must not stay payable.
  await giveUp(ctx, before)
  // It had been paid after all: the money is written down, and nobody is asked to pay it twice.
  return (await findPayment(ctx, before.id)) ? page : null
}

/**
 * Starts a payment on the restaurant's own gateway account and gives the page the guest pays on. Money only counts
 * once the gateway tells the server: ask onlinePayment() or wait for the "payments.captured" event.
 */
export async function startOnlinePayment(
  ctx: Ctx,
  input: OnlinePaymentRequest,
): Promise<{ paymentId: string; payUrl: string }> {
  const { purpose, amountFils, tipFils, language } = input
  if (!Number.isInteger(amountFils) || !Number.isInteger(tipFils) || amountFils <= 0 || tipFils < 0) {
    throw invalid('bad_amount', 'The amount must be more than nothing')
  }
  if (amountFils + tipFils < MINIMUM_ONLINE_FILS) {
    throw invalid('amount_too_small', 'Online payment starts at AED 2')
  }
  if (!input.returnPath.startsWith('/') || input.returnPath.startsWith('//')) {
    throw invalid('bad_return_path', 'The way back must be a path of this system')
  }
  // Only the server in charge of a branch can put money on its checks. Money for later, such as a deposit, can be
  // asked for in the cloud: the server in charge writes it down when it hears that it arrived.
  if (purpose === 'check' && !(await runsThisBranch(ctx))) {
    throw conflict('branch_elsewhere', 'This branch takes its orders on its own server')
  }
  const account = input.provider ? await accountOf(ctx, input.provider) : await activeAccount(ctx)
  if (!account?.active) throw invalid('online_payments_off', 'Online payment is not set up')
  const gateway = await gatewayFor(ctx, account)
  const company = companyNamed(account.provider)
  const phone = input.phone ? normalisePhone(input.phone) : null
  if (company?.asksPhone && !phone?.startsWith('+971')) {
    throw invalid('phone_needed', 'Give your UAE mobile number')
  }
  const reference = input.reference ?? null

  let guestId: string | null = null
  let staffId: string | null = null
  let description = 'Payment'
  if (purpose === 'check') {
    if (!input.checkId) throw invalid('check_required', 'Choose the bill to pay')
    await lockCheckMoney(ctx, input.checkId)
    const check = await checkForPayment(ctx, input.checkId)
    if (!check) throw notFound('Check')
    if (check.practice) throw conflict('practice_no_online', 'A practice bill is not paid online')
    if (check.status === 'paid') throw conflict('check_paid', 'This check is already paid')
    assertInvoiceable(check)

    // The same person pressing Pay again.
    const open = await samePage(
      ctx,
      reference,
      amountFils,
      tipFils,
      input.checkId,
      account.provider,
      input.linkId ?? null,
    )
    if (open) return open

    if (reference?.startsWith(QR_REFERENCE)) {
      const pages = await ctx.tx
        .selectFrom('payments.attempt')
        .select('id')
        .where('checkId', '=', input.checkId)
        .where('method', '=', 'online')
        .where('state', '=', 'waiting')
        .where('expiresAt', '>', ctx.now.toISOString())
        .execute()
      if (pages.length >= MOST_OPEN_PAGES) {
        throw conflict('payment_in_progress', 'Somebody else is paying this bill right now', { openFils: 0 })
      }
    }

    const free = check.openFils - (await reservedFils(ctx, input.checkId))
    if (amountFils > free) {
      if (amountFils <= check.openFils) {
        throw conflict('payment_in_progress', 'Somebody else is paying this bill right now', {
          openFils: free,
        })
      }
      throw conflict('overpayment', `Only ${check.openFils} fils are open on this check`, {
        openFils: check.openFils,
      })
    }
    guestId = check.guestId
    staffId = check.waiterId
    description = `Bill ${check.orderNumber}`
  } else {
    if (input.checkId) throw invalid('check_not_wanted', 'Only a payment for a bill names one')
    // The same person pressing Pay again gets the same page.
    if (purpose === 'deposit' || purpose === 'gift_card' || input.linkId) {
      const open = await samePage(
        ctx,
        reference,
        amountFils,
        tipFils,
        null,
        account.provider,
        input.linkId ?? null,
      )
      if (open) return open
    }
  }

  const id = ctx.newId()
  const expiresAt = new Date(ctx.now.getTime() + PAGE_MINUTES * 60_000)
  const back = `${ctx.services.guestUrl()}${withParam(input.returnPath, `payment=${id}`)}`
  const returnUrl = `${ctx.services.guestUrl()}${returnPath(id)}`
  let created: CreatedPayment
  try {
    created = await gateway.createPayment({
      paymentId: id,
      amountFils: amountFils + tipFils,
      tipFils,
      description,
      successUrl: back,
      cancelUrl: withParam(back, 'cancelled=1'),
      returnUrl,
      notifyUrl: `${ctx.services.guestUrl()}${webhookPath(account.id)}`,
      language,
      expiresAt,
      ...(phone ? { phone } : {}),
    })
  } catch (error) {
    if (!(error instanceof GatewayUnreachable || error instanceof GatewayRefused)) throw error
    ctx.services.log.warn({ error: error.message }, 'The payment gateway did not open a payment')
    // A way of paying later may say no to this guest or this amount: that is not an outage.
    if (error instanceof GatewayRefused && company && company.kind !== 'card') {
      throw new AppError(422, 'way_refused', 'This way of paying was not accepted. Choose another')
    }
    throw new AppError(502, 'gateway_unreachable', 'The payment company did not answer. Try again')
  }
  // A page the guest's browser has to post or draw is shown from an address of ours.
  const payUrl = 'payUrl' in created ? created.payUrl : `${ctx.services.guestUrl()}${payPagePath(id)}`
  await ctx.tx
    .insertInto('payments.attempt')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      kind: 'charge',
      method: 'online',
      purpose,
      checkId: input.checkId ?? null,
      referenceId: z.uuid().safeParse(reference).success ? reference : null,
      reference,
      linkId: input.linkId ?? null,
      amountFils,
      tipFils,
      provider: account.provider,
      providerRef: created.ref,
      payUrl,
      payPage: json({ back, ...('page' in created ? { page: created.page } : {}) }),
      language,
      guestId,
      staffId,
      startedAt: ctx.now.toISOString(),
      expiresAt: expiresAt.toISOString(),
    })
    .execute()
  await ctx.audit('payments.online_started', {
    entity: 'payment',
    entityId: id,
    details: { purpose, amountFils, tipFils, provider: account.provider },
  })
  await ctx.live('payments', { id })
  return { paymentId: id, payUrl }
}

/**
 * What the gateway says about a payment, by webhook or by being asked. Safe to hear any number of times and in any
 * order.
 */
export async function applyNews(ctx: Ctx, attemptId: string, news: GatewayStatus): Promise<void> {
  const seen = await attemptRow(ctx, attemptId)
  if (!seen) return
  const own = ctx.inBranch(seen.branchId)
  if (seen.checkId) await lockCheckMoney(own, seen.checkId)
  const attempt = await own.tx
    .selectFrom('payments.attempt')
    .selectAll()
    .where('id', '=', attemptId)
    .forUpdate()
    .executeTakeFirstOrThrow()
  if (attempt.kind !== 'charge' || attempt.method !== 'online') return
  // Money already written down is never written twice.
  if (await findPayment(own, attempt.id)) return
  if (news.state === 'paid') {
    // Money in another currency is not what was asked for: a person looks.
    if (news.currency && news.currency !== 'AED') {
      if (attempt.problem !== 'amount_differs') await finish(own, attempt, 'in_doubt', 'amount_differs')
      return
    }
    // Also when we had given up on it: the guest's money is gone all the same.
    if (news.amountFils !== null && news.amountFils !== attempt.amountFils + attempt.tipFils) {
      if (attempt.problem !== 'amount_differs') await finish(own, attempt, 'in_doubt', 'amount_differs')
      return
    }
    return received(own, attempt)
  }
  if (news.state === 'failed') {
    if (attempt.state !== 'failed') await finish(own, attempt, 'failed')
    return
  }
  await own.tx
    .updateTable('payments.attempt')
    .set({ checkedAt: own.now.toISOString() })
    .where('id', '=', attemptId)
    .execute()
}

async function gatewayOfAttempt(ctx: Ctx, attempt: AttemptRow) {
  const account = await accountOf(ctx, attempt.provider)
  return account ? gatewayFor(ctx, account) : null
}

/** Asks the gateway what became of a payment. Null: it did not answer. */
async function ask(ctx: Ctx, attempt: AttemptRow): Promise<GatewayStatus | null> {
  const gateway = await gatewayOfAttempt(ctx, attempt)
  if (!gateway || !attempt.providerRef) return null
  try {
    return await gateway.status(attempt.providerRef)
  } catch (error) {
    if (!(error instanceof GatewayUnreachable || error instanceof GatewayRefused)) throw error
    ctx.services.log.warn({ error: error.message }, 'Could not ask the payment gateway')
    return null
  }
}

/** Closes a payment page that is no longer wanted. When it was paid after all, the money is taken. */
export async function giveUp(ctx: Ctx, attempt: AttemptRow): Promise<void> {
  const gateway = await gatewayOfAttempt(ctx, attempt)
  if (!gateway || !attempt.providerRef) return
  let now: GatewayStatus
  try {
    now = await gateway.cancel(attempt.providerRef)
  } catch (error) {
    if (!(error instanceof GatewayUnreachable || error instanceof GatewayRefused)) throw error
    throw new AppError(502, 'gateway_unreachable', 'The payment company did not answer. Try again')
  }
  // A gateway that cannot close a page says it still waits: then it is only forgotten here, and a late payment
  // is still taken.
  await applyNews(ctx, attempt.id, now.state === 'pending' ? { state: 'failed', amountFils: null } : now)
}

/**
 * Before something unpaid is given up: closes the payment pages still open on a check, taking any money that
 * already arrived. "busy": money may still be on its way, so ask again later.
 */
export async function closeOpenPayments(ctx: Ctx, checkId: string): Promise<'free' | 'busy'> {
  await lockCheckMoney(ctx, checkId)
  const waiting = await ctx.tx
    .selectFrom('payments.attempt')
    .selectAll()
    .where('checkId', '=', checkId)
    .where('kind', '=', 'charge')
    .where('method', '=', 'online')
    .where('state', '=', 'waiting')
    .execute()
  let busy = false
  for (const attempt of waiting) {
    try {
      await giveUp(ctx, attempt)
    } catch (error) {
      if (!(error instanceof AppError && error.code === 'gateway_unreachable')) throw error
      busy = true
    }
  }
  return busy || (await reservedFils(ctx, checkId)) > 0 ? 'busy' : 'free'
}

/** Whether this company can take money online at all. */
export const onlinePaymentsOn = async (ctx: Ctx): Promise<boolean> => (await activeAccount(ctx)) !== undefined

/** The state of an online payment. Asks the gateway when we have heard nothing, as when a guest comes back. */
export async function onlinePayment(ctx: Ctx, paymentId: string): Promise<OnlinePaymentStatus> {
  let attempt = await attemptRow(ctx, paymentId)
  if (!attempt || attempt.branchId !== ctx.branch || attempt.method !== 'online') throw notFound('Payment')
  const since = new Date(ctx.now.getTime() - ASK_EVERY_SECONDS * 1000).toISOString()
  if (
    attempt.state === 'waiting' &&
    (!attempt.checkedAt || attempt.checkedAt <= since) &&
    (await runsThisBranch(ctx))
  ) {
    const news = await ask(ctx, attempt)
    if (news) await applyNews(ctx, attempt.id, news)
    attempt = (await attemptRow(ctx, paymentId)) as AttemptRow
  }
  const invoiceId =
    attempt.invoiceId ??
    (attempt.state === 'paid' && attempt.checkId
      ? (await checkForPayment(ctx, attempt.checkId))?.invoiceId
      : null)
  return {
    state: attempt.state as OnlinePaymentState,
    amountFils: attempt.amountFils,
    tipFils: attempt.tipFils,
    ...(invoiceId ? { invoiceId } : {}),
    ...(attempt.checkId ? { checkId: attempt.checkId } : {}),
  }
}

/**
 * The check-back for webhooks that never come. Runs every minute on the server in charge of the branch.
 */
export async function checkBack(ctx: Ctx): Promise<void> {
  const due = new Date(ctx.now.getTime() - 60_000).toISOString()
  const waiting = await ctx.tx
    .selectFrom('payments.attempt')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('method', '=', 'online')
    .where('kind', '=', 'charge')
    .where((eb) =>
      eb.or([
        eb('state', '=', 'waiting'),
        eb.and([eb('state', '=', 'in_doubt'), eb('problem', '=', 'gateway_unreachable')]),
      ]),
    )
    .where('startedAt', '<=', due)
    .orderBy('startedAt')
    .limit(20)
    .execute()
  const now = ctx.now.toISOString()
  for (const attempt of waiting) {
    const news = await ask(ctx, attempt)
    if (!news) {
      const silentSince = new Date(ctx.now.getTime() - UNREACHABLE_AFTER_MINUTES * 60_000).toISOString()
      if (attempt.state === 'waiting' && attempt.startedAt <= silentSince) {
        await finish(ctx, attempt, 'in_doubt', 'gateway_unreachable')
      }
      continue
    }
    if (news.state === 'pending' && attempt.expiresAt && attempt.expiresAt <= now) await giveUp(ctx, attempt)
    else await applyNews(ctx, attempt.id, news)
  }
}
