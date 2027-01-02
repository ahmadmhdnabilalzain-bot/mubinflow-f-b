/**
 * Calls from delivery apps. Each connection has its own address and secret. A call is believed only when its signature
 * fits, and a call that comes again changes nothing.
 */
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import { withSystem } from '../../../platform/db.ts'
import { AppError, notFound } from '../../../platform/errors.ts'
import { runAs } from '../../../platform/http.ts'
import type { Services } from '../../../platform/services.ts'
import { connectionFor } from '../application/connections.ts'
import { takeIn } from '../application/orders.ts'
import { toAccount } from '../application/shared.ts'
import type { AppMessage } from '../infrastructure/apps.ts'

export function channelsWebhooks(app: FastifyInstance, services: Services): void {
  app.removeAllContentTypeParsers()
  app.addContentTypeParser('*', { parseAs: 'buffer', bodyLimit: 256 * 1024 }, (_request, body, done) =>
    done(null, body),
  )
  app.post(
    '/channels/webhook/:appId',
    { config: { rateLimit: { max: 600, timeWindow: 60_000 } } },
    async (request) => {
      const { appId } = request.params as { appId: string }
      const row = z.uuid().safeParse(appId).success
        ? await withSystem(services.db, (tx) =>
            tx
              .selectFrom('channels.app')
              .selectAll()
              .where('id', '=', appId)
              .where('archivedAt', 'is', null)
              .executeTakeFirst(),
          )
        : undefined
      if (!row) throw notFound('Delivery app')
      const as = { companyId: row.companyId, branchId: row.branchId, actor: SYSTEM_ACTOR }
      const { connection, secret } = await runAs(services, as, async (ctx) => ({
        connection: await connectionFor(ctx, row),
        secret: (await ctx.unseal(row.secretSealed ? [row.secretSealed] : []))[0] ?? '',
      }))
      // The test app signs with the account's own secret, which it must have; a real one brings its own.
      if (!connection || (row.mode === 'test' && !secret)) throw notFound('Delivery app')
      let messages: AppMessage[] | null
      try {
        const body = Buffer.isBuffer(request.body) ? request.body : Buffer.from('')
        messages = connection.read(request.headers, body, secret, services.clock.now())
      } catch {
        throw new AppError(400, 'app_message', 'The message could not be read')
      }
      if (!messages) throw new AppError(401, 'app_signature', 'The signature does not fit')
      for (const message of messages) await runAs(services, as, (ctx) => takeIn(ctx, toAccount(row), message))
      return { ok: true }
    },
  )
}
