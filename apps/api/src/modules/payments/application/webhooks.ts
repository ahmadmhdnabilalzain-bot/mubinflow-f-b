import { sql } from 'kysely'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { AppError, notFound } from '../../../platform/errors.ts'
import { runAs } from '../../../platform/http.ts'
import { runsThisBranch } from '../../../platform/responsibility.ts'
import type { Services } from '../../../platform/services.ts'
import { BadSignature, type GatewayNews } from '../infrastructure/gateway.ts'
import { type AccountRow, gatewayFor, webhookSecretOf } from './account.ts'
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
      receivedAt: own.now.toISOString(),
    })
    .onConflict((c) => c.doNothing())
    .returning('id')
    .executeTakeFirst()
  if (!fresh) return
  // A venue with its own server hears of it when this row reaches it.
  if (await runsThisBranch(own)) await applyNews(own, attempt.id, news)
}

/** A gateway calling. Only what it signed with the account's secret is believed. */
export async function receiveWebhook(
  services: Services,
  accountId: string,
  rawBody: string,
  headers: Record<string, string | string[] | undefined>,
): Promise<void> {
  const account = await withSystem(services.db, (tx) =>
    tx.selectFrom('payments.gateway').selectAll().where('id', '=', accountId).executeTakeFirst(),
  )
  if (!account) throw notFound('Payment account')
  await runAs(services, { companyId: account.companyId, actor: SYSTEM_ACTOR }, async (ctx) => {
    const secret = await webhookSecretOf(ctx, account)
    const gateway = await gatewayFor(ctx, account)
    if (!secret) throw new AppError(401, 'bad_signature', 'This webhook cannot be checked yet')
    let news: GatewayNews | null
    try {
      news = gateway.readWebhook(rawBody, headers, secret, ctx.now)
    } catch (error) {
      if (!(error instanceof BadSignature || error instanceof SyntaxError)) throw error
      throw new AppError(401, 'bad_signature', 'The signature is not right')
    }
    if (news) await store(ctx, account, news)
  })
}

/** On a venue server: news the cloud heard for us has arrived. */
export async function newsArrived(ctx: Ctx, table: string, ids: readonly string[]): Promise<void> {
  if (table !== 'payments.gateway_event' || ids.length === 0) return
  const events = await ctx.tx
    .selectFrom('payments.gatewayEvent')
    .select(['attemptId', 'branchId', 'state', 'amountFils'])
    .where('id', 'in', [...ids])
    .orderBy('receivedAt')
    .execute()
  for (const event of events) {
    const own = ctx.inBranch(event.branchId)
    if (!(await runsThisBranch(own))) continue
    await applyNews(own, event.attemptId, {
      state: event.state as GatewayNews['state'],
      amountFils: event.amountFils,
    })
  }
}
