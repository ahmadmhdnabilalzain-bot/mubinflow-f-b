import { sql } from 'kysely'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { AppError, notFound } from '../../../platform/errors.ts'
import { runAs } from '../../../platform/http.ts'
import { runsThisBranch } from '../../../platform/responsibility.ts'
import type { Services } from '../../../platform/services.ts'
import type { CardSeen } from '../infrastructure/card.ts'
import {
  BadSignature,
  type Callback,
  type GatewayNews,
  GatewayRefused,
  GatewayUnreachable,
  type PaymentGateway,
} from '../infrastructure/gateway.ts'
import { companyNamed } from '../infrastructure/registry.ts'
import { type AccountRow, gatewayFor } from './account.ts'
import { applyNews } from './online.ts'

async function store(ctx: Ctx, account: AccountRow, news: GatewayNews): Promise<void> {
  const attempt = await ctx.tx
    .selectFrom('payments.attempt')
    .select(['id', 'branchId'])
    .where('companyId', '=', ctx.companyId)
    .where('provider', '=', account.provider)
    .where('providerRef', '=', news.ref)
    .where('kind', '=', 'charge')
    .executeTakeFirst()
  // Not known here, or not yet: the gateway sends it again, and the check-back asks anyway.
  if (!attempt) throw notFound('Payment')
  const own = ctx.inBranch(attempt.branchId)
  const fresh = await own.tx
    .insertInto('payments.gatewayEvent')
    .values({
      id: sql<string>`platform.stable_id(${own.companyId}::text, ${account.provider}::text, ${news.eventId})`,
      companyId: own.companyId,
      branchId: attempt.branchId,
      provider: account.provider,
      eventId: news.eventId,
      attemptId: attempt.id,
      state: news.state,
      amountFils: news.amountFils,
      currency: news.currency ?? null,
      cardScheme: news.card?.scheme ?? null,
      cardArea: news.card?.area ?? null,
      receivedAt: own.now.toISOString(),
    })
    .onConflict((c) => c.doNothing())
    .returning('id')
    .executeTakeFirst()
  if (!fresh) return
  // A venue with its own server hears of it when this row reaches it.
  if (await runsThisBranch(own)) await applyNews(own, attempt.id, news)
}

/** What was proven stays as it is; only the card is added. Without an answer the money is booked without it. */
async function withCard(gateway: PaymentGateway, news: GatewayNews): Promise<GatewayNews> {
  try {
    const { card } = await gateway.status(news.ref)
    return card ? { ...news, card } : news
  } catch (error) {
    if (!(error instanceof GatewayUnreachable || error instanceof GatewayRefused)) throw error
    return news
  }
}

/** The news in a callback: what it proves by itself, or what the company answers when asked because of it. */
async function newsIn(
  gateway: PaymentGateway,
  message: Callback,
  now: Date,
  ours: (ref: string) => Promise<boolean>,
  cardOnlyWhenAsked: boolean,
): Promise<GatewayNews | null> {
  let read: ReturnType<PaymentGateway['readCallback']>
  try {
    read = gateway.readCallback(message, now)
  } catch (error) {
    if (!(error instanceof BadSignature || error instanceof SyntaxError)) throw error
    throw new AppError(401, 'bad_signature', 'The signature is not right')
  }
  if (!read || !('askAgain' in read)) {
    const lacks = cardOnlyWhenAsked && read?.state === 'paid' && !read.card && (await ours(read.ref))
    return read && lacks ? withCard(gateway, read) : read
  }
  // Anybody can send such a message: the company is only asked about a payment we started with it.
  if (!(await ours(read.ref))) throw notFound('Payment')
  try {
    const status = await gateway.status(read.ref)
    return { ...status, ref: read.ref, eventId: `${read.ref}:${status.state}` }
  } catch (error) {
    if (!(error instanceof GatewayUnreachable || error instanceof GatewayRefused)) throw error
    // Answered with an error, so the company sends it again. The check-back asks too.
    throw new AppError(502, 'gateway_unreachable', 'The payment company did not answer')
  }
}

/** A company calling. Only what it can prove, or repeats when asked, is believed. */
export async function receiveWebhook(
  services: Services,
  accountId: string,
  message: Callback,
): Promise<Record<string, unknown>> {
  const account = await withSystem(services.db, (tx) =>
    tx.selectFrom('payments.gateway').selectAll().where('id', '=', accountId).executeTakeFirst(),
  )
  if (!account) throw notFound('Payment account')
  await runAs(services, { companyId: account.companyId, actor: SYSTEM_ACTOR }, async (ctx) => {
    const ours = async (ref: string) =>
      !!(await ctx.tx
        .selectFrom('payments.attempt')
        .select('id')
        .where('companyId', '=', ctx.companyId)
        .where('provider', '=', account.provider)
        .where('providerRef', '=', ref)
        .where('kind', '=', 'charge')
        .executeTakeFirst())
    const news = await newsIn(
      await gatewayFor(ctx, account),
      message,
      ctx.now,
      ours,
      companyNamed(account.provider)?.cardOnlyWhenAsked ?? false,
    )
    if (news) await store(ctx, account, news)
  })
  return companyNamed(account.provider)?.callbackAnswer ?? { ok: true }
}

/** On a venue server: news the cloud heard for us has arrived. */
export async function newsArrived(ctx: Ctx, table: string, ids: readonly string[]): Promise<void> {
  if (table !== 'payments.gateway_event' || ids.length === 0) return
  const events = await ctx.tx
    .selectFrom('payments.gatewayEvent')
    .select(['attemptId', 'branchId', 'state', 'amountFils', 'currency', 'cardScheme', 'cardArea'])
    .where('id', 'in', [...ids])
    .orderBy('receivedAt')
    .execute()
  for (const event of events) {
    const own = ctx.inBranch(event.branchId)
    if (!(await runsThisBranch(own))) continue
    await applyNews(own, event.attemptId, {
      state: event.state as GatewayNews['state'],
      amountFils: event.amountFils,
      currency: event.currency,
      ...(event.cardScheme || event.cardArea
        ? { card: { scheme: event.cardScheme, area: event.cardArea } as CardSeen }
        : {}),
    })
  }
}
