/**
 * Calls from booking sites. Each channel has its own address and secret. A call is believed only when its signature
 * fits. Only the server that guests reach answers: a venue's own server says there is nothing here.
 */
import type { FastifyInstance } from 'fastify'
import { ZodError, z } from 'zod'
import { AppError, notFound } from '../../../platform/errors.ts'
import { followsCloud } from '../../../platform/responsibility.ts'
import type { Services } from '../../../platform/services.ts'
import { asChannel, findChannel, isOperation, perform } from '../application/channels.ts'
import { signatureFits } from '../domain/channel-signature.ts'

const header = (value: string | string[] | undefined) => (typeof value === 'string' ? value : '')

export function reservationsWebhooks(app: FastifyInstance, services: Services): void {
  app.removeAllContentTypeParsers()
  app.addContentTypeParser('*', { parseAs: 'buffer', bodyLimit: 16 * 1024 }, (_request, body, done) =>
    done(null, body),
  )
  app.post(
    '/reservations/channel/:channelId/:operation',
    { config: { rateLimit: { max: 600, timeWindow: 60_000 } } },
    async (request) => {
      const { channelId, operation } = request.params as { channelId: string; operation: string }
      const channel =
        z.uuid().safeParse(channelId).success && isOperation(operation) && !(await followsCloud(services))
          ? await findChannel(services, channelId)
          : null
      if (!channel || !isOperation(operation)) throw notFound('Booking channel')
      const body = Buffer.isBuffer(request.body) ? request.body.toString() : ''
      const secret = await asChannel(services, channel, async (ctx) => {
        const [opened = ''] = await ctx.unseal([channel.secretSealed])
        return opened
      })
      const signed = signatureFits(
        {
          timestamp: header(request.headers['x-mf-timestamp']),
          signature: header(request.headers['x-mf-signature']),
          operation,
          body,
        },
        secret,
        services.clock.now(),
      )
      if (!signed) throw new AppError(401, 'channel_signature', 'The signature does not fit')
      // The venue's plan counts for a partner's booking as for one made on its own page.
      await services.entitlement?.({
        endpoint: { method: 'POST', path: '/reservations/channel', access: 'public' } as never,
        companyId: channel.companyId,
        closingHour: channel.closingHour,
      })
      try {
        const input: unknown = JSON.parse(body)
        const signature = header(request.headers['x-mf-signature'])
        return await perform(services, channel, operation, input, signature)
      } catch (error) {
        if (error instanceof SyntaxError || error instanceof ZodError) {
          throw new AppError(400, 'channel_message', 'The message could not be read')
        }
        throw error
      }
    },
  )
}
