import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import {
  BadSignature,
  GatewayRefused,
  type GatewayStatus,
  GatewayUnreachable,
  type PaymentGateway,
} from './gateway.ts'
import { hmacHex, sameSignature } from './signature.ts'

export const TEST_SIGNATURE_HEADER = 'x-test-signature'

const statusOf = (row: { state: string; amountFils: number }): GatewayStatus => {
  if (row.state === 'unreachable') throw new GatewayUnreachable('The test gateway was told not to answer')
  // 'refuses' was paid, and says no when asked to give it back. 'drops' does it and loses the answer.
  const paid = row.state === 'refuses' || row.state === 'drops'
  const state = paid ? 'paid' : (row.state as GatewayStatus['state'])
  return { state, amountFils: row.amountFils }
}

/** The message the test gateway sends about a payment, signed as a real one would be. */
export function testWebhook(secret: string, news: { ref: string; state: string; amountFils: number }) {
  const body = JSON.stringify({ id: `${news.ref}:${news.state}`, ...news })
  return { body, headers: { [TEST_SIGNATURE_HEADER]: hmacHex(secret, body) } }
}

/**
 * Stands in for a payment company so that everything can be tried without one: its payment page asks Pay or Decline.
 * What a real company would remember is kept in payments.test_session. No money ever moves.
 */
export function testGateway(ctx: Ctx, payAddress: (ref: string) => string, secret = ''): PaymentGateway {
  const find = (ref: string) =>
    ctx.tx
      .selectFrom('payments.testSession')
      .select(['state', 'amountFils'])
      .where('id', '=', ref)
      .executeTakeFirstOrThrow()
  return {
    async check() {},
    async createPayment(input) {
      await ctx.tx
        .insertInto('payments.testSession')
        .values({
          id: input.paymentId,
          companyId: ctx.companyId,
          branchId: ctx.branch,
          amountFils: input.amountFils,
          description: input.description,
          language: input.language,
          successUrl: input.successUrl,
          cancelUrl: input.cancelUrl,
        })
        .execute()
      return { ref: input.paymentId, payUrl: payAddress(input.paymentId) }
    },
    async status(ref) {
      return statusOf(await find(ref))
    },
    async cancel(ref) {
      await ctx.tx
        .updateTable('payments.testSession')
        .set({ state: 'failed' })
        .where('id', '=', ref)
        .where('state', '=', 'pending')
        .execute()
      return statusOf(await find(ref))
    },
    async refund({ ref, refundId, amountFils }) {
      const row = await find(ref)
      statusOf(row)
      if (row.state === 'refuses') throw new GatewayRefused('The test gateway was told to refuse')
      // One entry for each refund number: asked twice, it pays once.
      await ctx.tx
        .updateTable('payments.testSession')
        .set({ refunds: sql`refunds || jsonb_build_object(${refundId}::text, ${amountFils}::int)` })
        .where('id', '=', ref)
        .execute()
      if (row.state === 'drops') throw new GatewayUnreachable('The test gateway lost its answer')
      return { state: 'done', ref: `test-${refundId}` }
    },
    readCallback({ rawBody, headers }) {
      if (!secret) throw new BadSignature()
      const signature = headers[TEST_SIGNATURE_HEADER]
      if (typeof signature !== 'string' || !sameSignature(signature, hmacHex(secret, rawBody))) {
        throw new BadSignature()
      }
      const news = JSON.parse(rawBody) as { id: string; ref: string; state: string; amountFils: number }
      return {
        eventId: news.id,
        ref: news.ref,
        state: news.state as GatewayStatus['state'],
        amountFils: news.amountFils,
      }
    },
  }
}
