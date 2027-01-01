import { randomBytes, timingSafeEqual } from 'node:crypto'
import type { FastifyRequest } from 'fastify'
import type { Actor } from './actor.ts'
import type { SessionKind } from './session.ts'

/** Known only inside this running program. It marks requests that the sync module brought in from the cloud. */
const KEY = randomBytes(32).toString('hex')

/** Someone the cloud has already signed in. */
export interface RelayedSession {
  id: string
  companyId: string
  kind: SessionKind
  subjectId: string
  deviceId: string | null
  data: Record<string, unknown>
}

export function sessionOf(actor: Actor, companyId: string): RelayedSession {
  return {
    id: actor.sessionId ?? '',
    companyId,
    kind: actor.kind as SessionKind,
    subjectId: actor.id ?? '',
    deviceId: actor.kind === 'device' ? null : actor.deviceId,
    data: actor.data,
  }
}

export const relayHeaders = (session: RelayedSession) => ({
  'x-mf-relay-key': KEY,
  'x-mf-relay-session': encodeURIComponent(JSON.stringify(session)),
})

export function relayedSession(request: FastifyRequest, kind: SessionKind): RelayedSession | null {
  const key = request.headers['x-mf-relay-key']
  const session = request.headers['x-mf-relay-session']
  if (typeof key !== 'string' || typeof session !== 'string' || key.length !== KEY.length) return null
  if (!timingSafeEqual(Buffer.from(key), Buffer.from(KEY))) return null
  const parsed = JSON.parse(decodeURIComponent(session)) as RelayedSession
  return parsed.kind === kind ? parsed : null
}
