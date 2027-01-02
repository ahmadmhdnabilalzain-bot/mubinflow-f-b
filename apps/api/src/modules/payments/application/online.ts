import type { OnlinePaymentState } from '@mubinflow/contracts'
import { normalisePhone } from '@mubinflow/core'
import { sql } from 'kysely'
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { AppError, conflict, invalid, notFound } from '../../../platform/errors.ts'
import { runsThisBranch } from '../../../platform/responsibility.ts'
import { assertMaySettle, checkForPayment } from '../../ordering/index.ts'
import {
  type CreatedPayment,
  GatewayRefused,
  type GatewayStatus,
  GatewayUnreachable,
  sameReference,
} from '../infrastructure/gateway.ts'
import { companyNamed } from '../infrastructure/registry.ts'
import { accountOf, activeAccount, gatewayFor, webhookPath } from './account.ts'
import { linkKey } from './address-key.ts'
import { type AttemptRow, attemptRow, finish, noteCard, QR_REFERENCE, received } from './attempts.ts'
import { heldForBill } from './deposits.ts'
import { findPayment, lockCheckMoney, reservedFils } from './money.ts'
import { applyHeldDeposits, assertInvoiceable } from './pay.ts'
import { sendBackSurplus } from './surplus.ts'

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
  /** The bill had no room for the money: it is on its way back to the guest. */
  returned?: boolean
  /** Once the check is paid in full. */
  invoiceId?: string
  checkId?: string
}

export const payPagePath = (attemptId: string, key: string) => `/api/payments/pay-page/${attemptId}/${key}`
export const returnPath = (attemptId: string, key: string) => `/api/payments/return/${attemptId}/${key}`
/** How long a page that could not be closed is still asked about, and how often. */
const FOLLOW_HOURS = 48
const FOLLOW_EVERY_MINUTES = 5

export const withParam = (path: string, param: string) => `${path}${path.includes('?') ? '&' : '?'}${param}`

/** A page that no longer fits: closed at the company, and still to be written down as given up. */
interface Replaced {
  attempt: AttemptRow
  news: GatewayStatus | null
}

/**
 * The page already opened for this, when it still fits. One that no longer fits is closed at the company, but is only
 * given up here once the page that replaces it is written down: in between, what its money was for would count as
 * paid by nobody, and an offer could take a split part away under the guest (fault 278).
 */
async function samePage(
  ctx: Ctx,
  reference: string | null,
  amountFils: number,
  tipFils: number,
  checkId: string | null,
  provider: string,
  linkId: string | null,
): Promise<{ page: { paymentId: string; payUrl: string } } | { replaced: Replaced } | null> {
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
  if (same && before.expiresAt && before.expiresAt > ctx.now.toISOString()) return { page }
  // Only the server in charge may close a page: closing it can find the money and write it down. Elsewhere it may
  // have been paid already, so no second page is offered until that server has said.
  if (!(await runsThisBranch(ctx))) {
    throw conflict('payment_waiting', 'Your earlier payment is still being confirmed. Try again later')
  }
  // They changed their mind: the old page must not stay payable.
  const news = await closePage(ctx, before)
  if (news?.state !== 'paid') return { replaced: { attempt: before, news } }
  // It had been paid after all: the money is written down, and nobody is asked to pay it twice.
  await applyNews(ctx, before.id, news)
  return (await findPayment(ctx, before.id)) ? { page } : null
}

/** Whether money was already asked for or taken under this reference. */
export async function referenceTaken(ctx: Ctx, referenceId: string): Promise<boolean> {
  const asked = await ctx.tx
    .selectFrom('payments.attempt')
    .select('id')
    .where('referenceId', '=', referenceId)
    .union(ctx.tx.selectFrom('payments.payment').select('id').where('referenceId', '=', referenceId))
    .executeTakeFirst()
  return asked !== undefined
}

/**
 * Starts a payment on the restaurant's own gateway account and gives the page the guest pays on. Money only counts
 * once the gateway tells the server: ask onlinePayment() or wait for the "payments.captured" event.
 */
export async function startOnlinePayment(
  ctx: Ctx,
  input: OnlinePaymentRequest,
): Promise<{ paymentId: string; payUrl: string }> {
  const { purpose, tipFils, language } = input
  let { amountFils } = input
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
  // Test keys take public test cards: on a live system that would close real bills with no money.
  if (account.testMode && account.provider !== 'test' && ctx.services.config.env === 'production') {
    throw invalid('online_test_mode', 'Online payment is in test mode. Pay another way')
  }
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
  let billFils: number | undefined
  let replaced: Replaced | undefined
  if (purpose === 'check') {
    if (!input.checkId) throw invalid('check_required', 'Choose the bill to pay')
    await lockCheckMoney(ctx, input.checkId)
    const check = await checkForPayment(ctx, input.checkId)
    if (!check) throw notFound('Check')
    if (check.practice) throw conflict('practice_no_online', 'A practice bill is not paid online')
    if (check.status === 'paid') throw conflict('check_paid', 'This check is already paid')
    assertInvoiceable(check)
    await assertMaySettle(ctx, check.orderId)
    // The order's own deposit comes off first: a guest is never asked for it again.
    const held = await heldForBill(ctx, check.orderId)
    if (held > 0) {
      if (held >= check.openFils) {
        throw conflict('deposit_covers_bill', 'The deposit already covers this bill')
      }
      await applyHeldDeposits(ctx, input.checkId)
      const left = await checkForPayment(ctx, input.checkId)
      amountFils = Math.min(amountFils, left?.openFils ?? 0)
      check.openFils = left?.openFils ?? 0
    }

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
    if (open && 'page' in open) return open.page
    replaced = open?.replaced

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

    // The page being replaced no longer holds its part of the bill.
    const free = check.openFils - (await reservedFils(ctx, input.checkId, replaced?.attempt.id))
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
    billFils = check.totalFils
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
      if (open && 'page' in open) return open.page
      replaced = open?.replaced
    }
  }

  const id = ctx.newId()
  const expiresAt = new Date(ctx.now.getTime() + PAGE_MINUTES * 60_000)
  const back = `${ctx.services.guestUrl()}${withParam(input.returnPath, `payment=${id}`)}`
  const key = await linkKey(ctx, id)
  const returnUrl = `${ctx.services.guestUrl()}${returnPath(id, key)}`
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
  const payUrl = 'payUrl' in created ? created.payUrl : `${ctx.services.guestUrl()}${payPagePath(id, key)}`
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
      // What the bill came to when the page was opened: a page for another sum says that the bill changed.
      payPage: json({ back, billFils, ...('page' in created ? { page: created.page } : {}) }),
      language,
      guestId,
      staffId,
      startedAt: ctx.now.toISOString(),
      expiresAt: expiresAt.toISOString(),
    })
    .execute()
  if (replaced) await pageClosed(ctx, replaced.attempt, replaced.news)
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
  // An answer about another payment says nothing about this one.
  if (!sameReference(news.reference, attempt.id)) {
    if (news.state === 'paid' && attempt.problem !== 'amount_differs') {
      await finish(own, attempt, 'in_doubt', 'amount_differs')
    }
    return
  }
  if (news.state === 'paid') {
    // Money in another currency is not what was asked for: a person looks.
    if (news.currency && news.currency !== 'AED') {
      if (attempt.problem !== 'amount_differs') await finish(own, attempt, 'in_doubt', 'amount_differs')
      return
    }
    // Also when we had given up on it: the guest's money is gone all the same. "Paid" without saying how much is
    // not enough either.
    if (news.amountFils !== attempt.amountFils + attempt.tipFils) {
      if (attempt.problem !== 'amount_differs') await finish(own, attempt, 'in_doubt', 'amount_differs')
      return
    }
    await received(own, await noteCard(own, attempt, news.card))
    return sendBackSurplus(own, attempt.id)
  }
  if (news.state === 'failed') {
    if (attempt.state !== 'failed') await finish(own, attempt, 'failed')
    // The company says the page is over: nothing is left to ask about.
    if (attempt.followUntil) await note(own, attemptId, { followUntil: null })
    return
  }
  await note(own, attemptId, { checkedAt: own.now.toISOString() })
}

const note = (ctx: Ctx, attemptId: string, values: { checkedAt?: string; followUntil?: string | null }) =>
  ctx.tx.updateTable('payments.attempt').set(values).where('id', '=', attemptId).execute()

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

/** Asks the company to close a page. Null: we have no way to ask it. */
async function closePage(ctx: Ctx, attempt: AttemptRow): Promise<GatewayStatus | null> {
  const gateway = await gatewayOfAttempt(ctx, attempt)
  if (!gateway || !attempt.providerRef) return null
  try {
    return await gateway.cancel(attempt.providerRef)
  } catch (error) {
    if (!(error instanceof GatewayUnreachable || error instanceof GatewayRefused)) throw error
    throw new AppError(502, 'gateway_unreachable', 'The payment company did not answer. Try again')
  }
}

/** Writes down what closing a page came to. */
async function pageClosed(ctx: Ctx, attempt: AttemptRow, now: GatewayStatus | null): Promise<void> {
  if (!now) return
  if (now.state !== 'pending') return applyNews(ctx, attempt.id, now)
  // A gateway that cannot close a page says it still waits: it is forgotten here and asked about for two more days,
  // so that a late payment is still taken.
  await applyNews(ctx, attempt.id, { state: 'failed', amountFils: null })
  const last = Math.max(ctx.now.getTime(), attempt.expiresAt ? Date.parse(attempt.expiresAt) : 0)
  await note(ctx.inBranch(attempt.branchId), attempt.id, {
    followUntil: new Date(last + FOLLOW_HOURS * 3_600_000).toISOString(),
  })
}

/** Closes a payment page that is no longer wanted. When it was paid after all, the money is taken. */
export async function giveUp(ctx: Ctx, attempt: AttemptRow): Promise<void> {
  await pageClosed(ctx, attempt, await closePage(ctx, attempt))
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
    // Also without an answer, so that a screen left open does not call a silent company every second.
    else await note(ctx, attempt.id, { checkedAt: ctx.now.toISOString() })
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
    ...(attempt.problem === 'given_back' || attempt.problem === 'giving_back' ? { returned: true } : {}),
    ...(invoiceId ? { invoiceId } : {}),
    ...(attempt.checkId ? { checkId: attempt.checkId } : {}),
  }
}

/**
 * The check-back for webhooks that never come. Runs every minute on the server in charge of the branch.
 */
export async function checkBack(ctx: Ctx): Promise<void> {
  const due = new Date(ctx.now.getTime() - 60_000).toISOString()
  const online = ctx.tx
    .selectFrom('payments.attempt')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('method', '=', 'online')
    .where('kind', '=', 'charge')
  // The longest unasked first, so that a few that never answer cannot keep the others waiting.
  const waiting = await online
    .where((eb) =>
      eb.or([
        eb('state', '=', 'waiting'),
        eb.and([eb('state', '=', 'in_doubt'), eb('problem', '=', 'gateway_unreachable')]),
      ]),
    )
    .where('startedAt', '<=', due)
    .orderBy(sql`checked_at asc nulls first`)
    .orderBy('startedAt')
    .limit(20)
    .execute()
  const again = new Date(ctx.now.getTime() - FOLLOW_EVERY_MINUTES * 60_000).toISOString()
  const givenUp = await online
    .where('state', '=', 'failed')
    .where('followUntil', '>', ctx.now.toISOString())
    .where((eb) => eb.or([eb('checkedAt', 'is', null), eb('checkedAt', '<=', again)]))
    .orderBy(sql`checked_at asc nulls first`)
    .limit(10)
    .execute()
  const now = ctx.now.toISOString()
  for (const attempt of [...waiting, ...givenUp]) {
    const news = await ask(ctx, attempt)
    if (!news) {
      const silentSince = new Date(ctx.now.getTime() - UNREACHABLE_AFTER_MINUTES * 60_000).toISOString()
      if (attempt.state === 'waiting' && attempt.startedAt <= silentSince) {
        await finish(ctx, attempt, 'in_doubt', 'gateway_unreachable')
      }
      await note(ctx, attempt.id, { checkedAt: now })
      continue
    }
    const over = news.state === 'pending' && attempt.expiresAt && attempt.expiresAt <= now
    if (!over || attempt.state === 'failed') {
      await applyNews(ctx, attempt.id, news)
      continue
    }
    try {
      await giveUp(ctx, attempt)
    } catch (error) {
      // One company that does not answer must not undo what was just heard from the others.
      if (!(error instanceof AppError && error.code === 'gateway_unreachable')) throw error
      await note(ctx, attempt.id, { checkedAt: now })
    }
  }
}
