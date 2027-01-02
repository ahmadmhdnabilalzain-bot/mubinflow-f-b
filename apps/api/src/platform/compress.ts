import { promisify } from 'node:util'
import { constants, gzip } from 'node:zlib'
import type { FastifyInstance } from 'fastify'

const pack = promisify(gzip)
/** Below this the packing costs more than the line saves. */
const WORTH_IT = 1_400

/**
 * Packs long JSON answers for whoever takes them packed: a menu or a list is a fifth of its size, which matters on a
 * guest's phone and on a venue's line to the cloud.
 */
export function compressJson(app: FastifyInstance): void {
  app.addHook('onSend', async (request, reply, payload) => {
    if (typeof payload !== 'string' || payload.length < WORTH_IT) return payload
    if (!String(reply.getHeader('content-type') ?? '').startsWith('application/json')) return payload
    // A venue server reads what the cloud passed to it as text, and passes that on.
    if (request.headers['x-mf-relay-key'] !== undefined) return payload
    if (!/\bgzip\b(?!\s*;\s*q=0(?![.\d]))/.test(String(request.headers['accept-encoding'] ?? '')))
      return payload
    reply.header('content-encoding', 'gzip')
    reply.header('vary', 'accept-encoding')
    reply.removeHeader('content-length')
    return pack(payload, { level: constants.Z_BEST_SPEED })
  })
}
