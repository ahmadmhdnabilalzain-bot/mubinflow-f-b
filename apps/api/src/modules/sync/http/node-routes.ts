import {
  CertificateRequest,
  PairRequest,
  PushRequest,
  RecoveredRequest,
  RecoverRequest,
  ServerHello,
} from '@mubinflow/contracts'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { notFound } from '../../../platform/errors.ts'
import { MAX_UPLOAD_BYTES } from '../../../platform/files.ts'
import type { Services } from '../../../platform/services.ts'
import {
  copy,
  goLive,
  hello,
  mayFetchFile,
  missingFiles,
  mustServe,
  ownsFile,
  pair,
  pull,
  push,
  recover,
  recovered,
  tablesOf,
  venuePeer,
} from '../application/serve-venue.ts'
import { venueCertificate } from '../application/venue-certificates.ts'
import type { SyncTables } from '../infrastructure/tables.ts'
import type { VenueConnections } from '../infrastructure/venue-connections.ts'

const FileId = z.object({ id: z.uuid() })
const PUSH_LIMIT = 32 * 1024 * 1024

/** What venue servers call on the cloud. Each call carries the server's token. */
export function nodeRoutes(app: FastifyInstance, services: Services, connections: VenueConnections): void {
  const peerOf = (request: FastifyRequest) => venuePeer(services, request.headers.authorization)
  let tables: Promise<SyncTables> | null = null
  const syncTables = () => {
    tables ??= tablesOf(services)
    return tables
  }

  app.post('/sync/node/pair', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, (request) =>
    pair(services, PairRequest.parse(request.body)),
  )
  app.post('/sync/node/hello', async (request) =>
    hello(services, await peerOf(request), ServerHello.parse(request.body)),
  )
  app.get('/sync/node/copy', async (request) => {
    const { cursor } = z.object({ cursor: z.string().max(100).optional() }).parse(request.query)
    return copy(services, await syncTables(), await peerOf(request), cursor ?? null)
  })
  app.get('/sync/node/pull', async (request) => {
    const Position = z.coerce.number().int().min(0)
    const query = z.object({ after: Position, confirmed: Position.optional() }).parse(request.query)
    return pull(services, await syncTables(), await peerOf(request), query.after, query.confirmed ?? null)
  })
  app.post('/sync/node/push', { bodyLimit: PUSH_LIMIT }, async (request) =>
    push(services, await syncTables(), await peerOf(request), PushRequest.parse(request.body)),
  )
  app.post('/sync/node/recover', { bodyLimit: PUSH_LIMIT }, async (request) =>
    recover(services, await syncTables(), await peerOf(request), RecoverRequest.parse(request.body)),
  )
  app.post('/sync/node/recovered', async (request) =>
    recovered(services, await peerOf(request), RecoveredRequest.parse(request.body).recover),
  )
  app.post(
    '/sync/node/certificate',
    { config: { rateLimit: { max: 30, timeWindow: '1 hour' } } },
    async (request) =>
      venueCertificate(services, await peerOf(request), CertificateRequest.parse(request.body)),
  )
  app.post('/sync/node/live', async (request) => goLive(services, await peerOf(request)))

  app.post('/sync/node/files/missing', async (request) => {
    const { ids } = z.object({ ids: z.array(z.uuid()).max(1_000) }).parse(request.body)
    return missingFiles(services, await peerOf(request), ids)
  })
  app.get('/sync/node/files/:id', async (request, reply) => {
    const { id } = FileId.parse(request.params)
    const peer = await peerOf(request)
    mustServe(peer)
    if (!(await mayFetchFile(services, peer, id)) || !(await services.files.has(id))) throw notFound('File')
    return reply.type('application/octet-stream').send(await services.files.read(id))
  })
  app.register(async (scope) => {
    scope.addContentTypeParser(
      'application/octet-stream',
      { parseAs: 'buffer', bodyLimit: MAX_UPLOAD_BYTES },
      (_request, body, done) => done(null, body),
    )
    scope.post('/sync/node/files/:id', { bodyLimit: MAX_UPLOAD_BYTES }, async (request) => {
      const { id } = FileId.parse(request.params)
      const peer = await peerOf(request)
      if (!(await ownsFile(services, peer, id))) throw notFound('File')
      // Contents never change: the first copy stays.
      if (!(await services.files.has(id))) await services.files.write(id, request.body as Buffer)
      return { ok: true }
    })
  })

  app.get(
    '/sync/node/line',
    {
      websocket: true,
      preValidation: async (request) => {
        await peerOf(request)
      },
    },
    async (socket, request) => {
      const peer = await peerOf(request)
      // A replaced server hears nothing any more. It is let in only to be told to hang up, and then asks for its state.
      if (peer.state === 'replaced') return socket.close(4001, 'This server was replaced')
      connections.open(peer, socket)
    },
  )
}
