import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Services } from '../../../platform/services.ts'
import { testPay, testPayPage } from '../application/test-pay.ts'
import { receiveWebhook } from '../application/webhooks.ts'

const Params = z.object({ id: z.uuid() })
/** A gateway sends many in a busy hour. This only stops somebody hammering with unsigned ones. */
const LIMIT = { config: { rateLimit: { max: 600, timeWindow: '1 minute' } } }

/** What gateways and their payment pages call. No sign-in: a webhook proves itself by its signature. */
export function paymentWebhooks(app: FastifyInstance, services: Services): void {
  // Signatures are over the exact bytes sent, so the body stays text here.
  app.removeContentTypeParser('application/json')
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, done) =>
    done(null, body),
  )
  app.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'string' },
    (_request, body, done) => done(null, body),
  )

  app.post('/payments/webhooks/:id', { ...LIMIT, bodyLimit: 256 * 1024 }, async (request) => {
    const { id } = Params.parse(request.params)
    await receiveWebhook(services, id, String(request.body ?? ''), request.headers)
    return { ok: true }
  })

  app.get('/payments/test-pay/:id', LIMIT, async (request, reply) => {
    const { id } = Params.parse(request.params)
    return reply.type('text/html; charset=utf-8').send(await testPayPage(services, id))
  })
  app.post('/payments/test-pay/:id', LIMIT, async (request, reply) => {
    const { id } = Params.parse(request.params)
    const action = new URLSearchParams(String(request.body ?? '')).get('action')
    const to = await testPay(services, id, action === 'pay' ? 'pay' : 'decline')
    return reply.code(303).header('location', to).send()
  })
}
