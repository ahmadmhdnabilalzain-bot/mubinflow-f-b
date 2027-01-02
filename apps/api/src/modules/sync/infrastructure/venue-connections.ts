import { ToCloud, type ToVenue } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { WebSocket } from 'ws'
import type { LiveMessage } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { AppError } from '../../../platform/errors.ts'
import { sessionOf } from '../../../platform/relay.ts'
import type { BranchGate, Services } from '../../../platform/services.ts'
import type { VenuePeer } from '../application/serve-venue.ts'
import { readMessage } from './line-message.ts'

const REQUEST_MS = 15_000
const RELEASE_MS = 60_000
const PING_MS = 20_000
/** Only what the venue server needs to carry out a request. Never cookies or session tokens. */
const PASSED_HEADERS = ['x-branch-id', 'x-approval', 'idempotency-key', 'content-type', 'accept-language']

interface Connection {
  peer: VenuePeer
  socket: WebSocket
  waiting: Map<string, (answer: Extract<ToCloud, { t: 'answer' }>) => void>
}

/** The cloud's open lines to venue servers. Every line is opened by the venue, so no venue needs an open port. */
export class VenueConnections {
  readonly #services: Services
  readonly #connections = new Map<string, Connection>()
  #stops: (() => void)[] = []

  constructor(services: Services) {
    this.#services = services
  }

  start(): void {
    const { live } = this.#services
    this.#stops = [
      live.onChanges((companyId) => this.#toCompany(companyId, () => ({ t: 'changes' }))),
      // Announced once a change to the servers is committed. A line that was open before must not stay open.
      live.subscribe(({ topic, id }) => {
        if (topic === 'sync' && id && this.#connections.has(id)) this.#dropIfGone(id)
      }),
      live.subscribe(({ companyId, via, ...message }) =>
        this.#toCompany(companyId, (peer) =>
          via === peer.id || (message.branchId && message.branchId !== peer.branchId)
            ? null
            : { t: 'live', messages: [message] },
        ),
      ),
    ]
  }

  stop(): void {
    for (const stop of this.#stops) stop()
    for (const { socket } of this.#connections.values()) socket.close(1001, 'Server is restarting')
  }

  /** Cuts the line of a server that was disconnected or replaced. */
  #dropIfGone(peerId: string): void {
    withSystem(this.#services.side, (tx) =>
      tx
        .selectFrom('platform.syncPeer')
        .select(['state', 'revokedAt'])
        .where('id', '=', peerId)
        .executeTakeFirst(),
    )
      .then((peer) => {
        if (peer && peer.state !== 'replaced' && !peer.revokedAt) return
        this.#connections.get(peerId)?.socket.close(4001, 'This server was disconnected')
      })
      .catch((error) => this.#services.log.warn({ err: error }, 'Could not check a venue connection'))
  }

  isOnline(peerId: string): boolean {
    return this.#connections.has(peerId)
  }

  #toCompany(companyId: string, message: (peer: VenuePeer) => ToVenue | null): void {
    for (const connection of this.#connections.values()) {
      if (connection.peer.companyId !== companyId) continue
      const toSend = message(connection.peer)
      if (toSend) this.#send(connection, toSend)
    }
  }

  #send(connection: Connection, message: ToVenue): void {
    connection.socket.send(JSON.stringify(message))
  }

  open(peer: VenuePeer, socket: WebSocket): void {
    this.#connections.get(peer.id)?.socket.close(4000, 'Connected again from elsewhere')
    const connection: Connection = { peer, socket, waiting: new Map() }
    this.#connections.set(peer.id, connection)
    let alive = true
    const ping = setInterval(() => {
      if (!alive) return socket.terminate()
      alive = false
      socket.ping()
    }, PING_MS)
    socket.on('error', () => socket.terminate())
    socket.on('pong', () => {
      alive = true
    })
    socket.on('message', (raw) => {
      alive = true
      const message = readMessage(ToCloud, raw)
      if (!message) return
      if (message.t === 'answer') connection.waiting.get(message.id)?.(message)
      else this.#announce(peer, message.messages)
    })
    socket.on('close', () => {
      clearInterval(ping)
      if (this.#connections.get(peer.id) === connection) this.#connections.delete(peer.id)
      for (const answer of connection.waiting.values()) {
        answer({ t: 'answer', id: '', status: 0, contentType: null, body: '' })
      }
      this.#announce(peer, [{ topic: 'sync', branchId: null }])
    })
    this.#announce(peer, [{ topic: 'sync', branchId: null }])
    this.#send(connection, { t: 'changes' })
  }

  /** Screens watching the cloud hear about changes in the venue. */
  #announce(peer: VenuePeer, messages: readonly LiveMessage[]): void {
    for (const message of messages) {
      const payload = JSON.stringify({ ...message, companyId: peer.companyId, via: peer.id })
      sql`select pg_notify('mf_live', ${payload})`
        .execute(this.#services.db)
        .catch((error) => this.#services.log.warn({ err: error }, 'Could not pass on a live message'))
    }
  }

  #ask(connection: Connection, message: ToVenue & { id: string }, ms: number) {
    return new Promise<Extract<ToCloud, { t: 'answer' }> | null>((resolve) => {
      const finish = (answer: Extract<ToCloud, { t: 'answer' }> | null) => {
        clearTimeout(timer)
        connection.waiting.delete(message.id)
        resolve(answer?.status === 0 ? null : answer)
      }
      const timer = setTimeout(() => finish(null), ms)
      connection.waiting.set(message.id, finish)
      this.#send(connection, message)
    })
  }

  /** Asks a venue server to finish its work and send everything. */
  async release(peerId: string): Promise<boolean> {
    const connection = this.#connections.get(peerId)
    if (!connection) return false
    const answer = await this.#ask(connection, { t: 'release', id: crypto.randomUUID() }, RELEASE_MS)
    return answer?.status === 200
  }

  /** Passes work for a branch with its own server to that server. */
  gate: BranchGate = async ({ endpoint, branch, actor, request, reply }) => {
    // What only the cloud does is done here, also for a branch with its own server.
    if (branch.runMode !== 'venue' || endpoint.only === 'cloud') return false
    // The node id is what a server said about itself when it was connected, so the company and branch must fit as well.
    const connection = [...this.#connections.values()].find(
      (c) =>
        c.peer.nodeId === branch.nodeId &&
        c.peer.companyId === branch.companyId &&
        c.peer.branchId === branch.id,
    )
    const reading = endpoint.method === 'GET'
    const headers = Object.fromEntries(
      PASSED_HEADERS.flatMap((name) => {
        const value = request.headers[name]
        return typeof value === 'string' ? [[name, value]] : []
      }),
    )
    const answer = connection
      ? await this.#ask(
          connection,
          {
            t: 'request',
            id: crypto.randomUUID(),
            method: endpoint.method,
            url: request.url,
            headers: { ...headers, 'x-branch-id': branch.id },
            body: request.body ?? null,
            session: sessionOf(actor, branch.companyId),
          },
          REQUEST_MS,
        )
      : null
    // A person signed in here but not known there yet must not be signed out because of it.
    if (answer && answer.status !== 401 && answer.status < 502) {
      reply
        .code(answer.status)
        .type(answer.contentType ?? 'application/json')
        .send(answer.body)
      return true
    }
    if (reading) {
      // The cloud's own copy, clearly marked as such.
      reply.header('x-mf-copy', 'true')
      return false
    }
    if (connection) {
      throw new AppError(504, 'venue_no_answer', 'The venue did not answer. Check before trying again.')
    }
    throw new AppError(503, 'venue_offline', 'The venue is not connected right now. Nothing was changed.')
  }
}
