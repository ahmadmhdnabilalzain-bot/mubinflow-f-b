import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { Services } from '../../../platform/services.ts'
import { payPage, returnedGuest } from '../application/pay-page.ts'
import { testPay, testPayPage } from '../application/test-pay.ts'
import { receiveWebhook } from '../application/webhooks.ts'

const Params = z.object({ id: z.uuid() })
const Private = z.object({ id: z.uuid(), key: z.string().max(64) })
/** A gateway sends many in a busy hour. This only stops somebody hammering with unsigned ones. */
const LIMIT = { config: { rateLimit: { max: 600, timeWindow: '1 minute' } } }

const callbackOf = (request: FastifyRequest) => ({
  rawBody: String(request.body ?? ''),
  headers: request.headers,
  query: request.url.split('?')[1] ?? '',
})

/** What payment companies and their pages call. No sign-in: a callback proves itself, or is asked about. */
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

  // Some companies send text/plain, or no content type at all.
  app.addContentTypeParser('*', { parseAs: 'string' }, (_request, body, done) => done(null, body))

  app.route({
    method: ['GET', 'POST'],
    url: '/payments/webhooks/:id',
    ...LIMIT,
    bodyLimit: 256 * 1024,
    handler: async (request) => {
      const { id } = Params.parse(request.params)
      return receiveWebhook(services, id, callbackOf(request))
    },
  })

  app.get('/payments/pay-page/:id/:key', LIMIT, async (request, reply) => {
    const { id, key } = Private.parse(request.params)
    const page = await payPage(services, id, key)
    return reply
      .header('content-security-policy', page.securityPolicy)
      .header('cache-control', 'no-store')
      .type('text/html; charset=utf-8')
      .send(page.html)
  })

  // Where a company sends the guest's browser back to, some of them by posting a form.
  app.route({
    method: ['GET', 'POST'],
    url: '/payments/return/:id/:key',
    ...LIMIT,
    bodyLimit: 256 * 1024,
    handler: async (request, reply) => {
      const { id, key } = Private.parse(request.params)
      const to = await returnedGuest(services, id, key, callbackOf(request))
      return reply.code(303).header('location', to).send()
    },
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
