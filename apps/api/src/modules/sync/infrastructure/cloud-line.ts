import { type CloudLink, type ToCloud, ToVenue } from '@mubinflow/contracts'
import type { FastifyInstance } from 'fastify'
import { sql } from 'kysely'
import WebSocket from 'ws'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import { storeCompanyKey } from '../../../platform/company-key.ts'
import type { Ctx, LiveMessage } from '../../../platform/context.ts'
import { seal, unseal } from '../../../platform/crypto.ts'
import { type Tx, withSystem } from '../../../platform/db.ts'
import { AppError } from '../../../platform/errors.ts'
import { runAs } from '../../../platform/http.ts'
import { readMigrations } from '../../../platform/migrate.ts'
import { relayHeaders } from '../../../platform/relay.ts'
import type { BranchGate, Services } from '../../../platform/services.ts'
import { applyChanges } from './applier.ts'
import { keepCertificate } from './certificate-keeper.ts'
import { copyRows, readChanges, settledThrough } from './change-log.ts'
import { CloudClient } from './cloud-client.ts'
import { readMessage } from './line-message.ts'
import { loadSyncTables, type SyncTables } from './tables.ts'

const LOOK_AGAIN_MS = 15_000
const SILENCE_MS = 50_000
const MAX_LIVE = 200
/** A venue must be back in step soon after its internet returns. */
const MAX_WAIT_MS = 5_000
/** When the cloud asked for the branch but still has not taken it after this time, the venue carries on. */
const RELEASE_MS = 90_000

type LinkState = 'copying' | 'live' | 'releasing' | 'replaced'
interface Link {
  id: string
  companyId: string
  branchId: string
  /** The cloud's node. */
  nodeId: string
  cloudUrl: string
  state: LinkState
}

/** How this program identifies itself to the cloud. */
export function aboutThisServer(services: Services) {
  return {
    nodeId: services.nodeId,
    version: process.env.MF_VERSION ?? 'development',
    migrations: readMigrations().map((m) => m.name),
    clock: services.clock.now().toISOString(),
    recovers: true,
  }
}

/**
 * A venue server's side of the connection. It sends its changes, fetches the cloud's, keeps a line open for requests from
 * outside, and goes on working by itself whenever the cloud cannot be reached.
 */
export class CloudLine {
  readonly #services: Services
  readonly #http: FastifyInstance
  #link: Link | null = null
  #client: CloudClient | null = null
  #socket: WebSocket | null = null
  #tables: SyncTables | null = null
  #running = false
  #stops: (() => void)[] = []
  #busy: Promise<void> | null = null
  #again = false
  #failures = 0
  #timer: NodeJS.Timeout | undefined
  #lastHeard = 0
  /** When this server last stopped working because the cloud asked for the branch. */
  #releasingSince = Date.now()
  #outgoing: LiveMessage[] = []
  /** The cloud said it does not know this server. */
  #forgotten = false
  /** When the certificate is looked at next. */
  #certificateDue = 0
  #copied: { tables: number; of: number } | null = null

  constructor(services: Services, http: FastifyInstance) {
    this.#services = services
    this.#http = http
  }

  get state(): LinkState | 'unlinked' {
    return this.#link?.state ?? 'unlinked'
  }
  get companyId(): string | null {
    return this.#link?.companyId ?? null
  }
  get cloudUrl(): string | null {
    return this.#link?.cloudUrl ?? null
  }
  get online(): boolean {
    return this.#socket?.readyState === WebSocket.OPEN
  }
  get copied() {
    return this.#copied
  }

  async start(): Promise<void> {
    this.#running = true
    const { live, files } = this.#services
    this.#stops = [
      live.onChanges(() => this.kick()),
      live.subscribe(({ companyId: _, via, ...message }) => {
        if (via || !this.#link) return
        this.#outgoing.push(message)
        // During a long outage only the latest matter: screens load everything again afterwards.
        if (this.#outgoing.length > MAX_LIVE) this.#outgoing.shift()
        this.kick()
      }),
    ]
    files.fetchMissing = async (id) => {
      try {
        return (await this.#client?.download(id)) ?? null
      } catch {
        return null
      }
    }
    await this.load()
  }

  async stop(): Promise<void> {
    this.#running = false
    clearTimeout(this.#timer)
    for (const stop of this.#stops) stop()
    this.#socket?.terminate()
    await this.#busy?.catch(() => undefined)
  }

  /** Reads the connection from the database, at the start and after connecting. */
  async load(): Promise<void> {
    const row = await withSystem(this.#services.db, (tx) =>
      tx
        .selectFrom('platform.syncPeer')
        .selectAll()
        .where('kind', '=', 'cloud')
        .where('revokedAt', 'is', null)
        .executeTakeFirst(),
    )
    if (!row?.url || !row.tokenSealed || !row.branchId || !row.nodeId || row.state === 'waiting') return
    this.#link = {
      id: row.id,
      companyId: row.companyId,
      branchId: row.branchId,
      nodeId: row.nodeId,
      cloudUrl: row.url,
      state: row.state,
    }
    this.#client = new CloudClient(
      row.url,
      unseal(row.tokenSealed, this.#services.config.secretKey, row.companyId),
    )
    this.kick()
  }

  /** Connects a fresh server with the code from the cloud. */
  async pair(cloudUrl: string, code: string) {
    // A server the cloud forgot keeps its records and its work: it says which branch it holds.
    const before = this.#link
    const holds = before ? { companyId: before.companyId, branchId: before.branchId } : undefined
    const answer = await new CloudClient(cloudUrl, null).pair({
      ...aboutThisServer(this.#services),
      code,
      ...(holds ? { holds } : {}),
    })
    const { config, db, clock } = this.#services
    await withSystem(db, async (tx) => {
      if (before) {
        await tx
          .updateTable('platform.syncPeer')
          .set({ revokedAt: clock.now().toISOString() })
          .where('id', '=', before.id)
          .execute()
      }
      await tx
        .insertInto('platform.syncPeer')
        .values({
          id: answer.peerId,
          companyId: answer.companyId,
          branchId: answer.branchId,
          nodeId: answer.cloudNodeId,
          kind: 'cloud',
          name: 'Cloud',
          url: cloudUrl,
          tokenSealed: seal(answer.token, config.secretKey, answer.companyId),
          state: before ? 'live' : 'copying',
          pairedAt: clock.now().toISOString(),
          ackedPosition: 0,
        })
        .execute()
      await tx.updateTable('platform.node').set({ companyId: answer.companyId }).execute()
      const key = Buffer.from(answer.companyKey, 'base64url')
      await storeCompanyKey(tx, this.#services, answer.companyId, key)
    })
    this.#socket?.terminate()
    this.#forgotten = false
    this.#failures = 0
    await this.load()
    return { companyName: answer.companyName, branchName: answer.branchName }
  }

  /**
   * Syncs soon. Calls during a round lead to one more round after it. While the cloud cannot be reached, the next try
   * stays when it was planned, so a busy evening without internet does not turn into a flood of attempts.
   */
  kick(): void {
    this.#again = true
    if (!this.#failures) this.#start()
  }

  #start(): void {
    if (!this.#running || !this.#link || this.#busy) return
    this.#again = true
    clearTimeout(this.#timer)
    this.#busy = this.#rounds().finally(() => {
      this.#busy = null
      if (!this.#running || this.state === 'unlinked') return
      if (this.#again && !this.#failures) return this.#start()
      // Spread out, so that all venues do not return in the same second after the cloud was away.
      const wait = this.#failures
        ? Math.min(500 * 2 ** (this.#failures - 1), MAX_WAIT_MS) * (0.8 + Math.random() * 0.4)
        : LOOK_AGAIN_MS
      this.#timer = setTimeout(() => this.#start(), wait)
    })
  }

  async #rounds(): Promise<void> {
    while (this.#again && this.#running) {
      this.#again = false
      try {
        await this.round()
        this.#failures = 0
      } catch (error) {
        this.#failures += 1
        await this.#noteError(error as Error)
        return
      }
    }
  }

  /** One full exchange: finish the copy if needed, send ours, fetch theirs, pass on live messages, exchange files. */
  async round(): Promise<void> {
    const link = this.#link
    const client = this.#client
    if (!link || !client) return
    this.#tables ??= await withSystem(this.#services.db, loadSyncTables)
    if (!this.online) await this.#connect(client)
    await this.#copy(client)
    await this.#push(client)
    await this.#pull(client)
    // After records were sent back to the cloud, the next round copies again before anything else.
    if (link.state === 'copying') await this.#goLive(client)
    const messages = this.#outgoing.splice(0)
    if (messages.length > 0) this.#tell({ t: 'live', messages })
    await this.#update({ lastSeenAt: this.#services.clock.now().toISOString(), lastError: null })
    this.#lookAtCertificate(client)
  }

  /** Beside the sync, never in its way: an authority can take minutes. Twice a day, and in an hour after a failure. */
  #lookAtCertificate(client: CloudClient): void {
    const { certDir } = this.#services.config
    const now = this.#services.clock.now()
    if (!certDir || now.getTime() < this.#certificateDue) return
    this.#certificateDue = now.getTime() + 12 * 3_600_000
    keepCertificate(client, certDir, now).catch((error) => {
      this.#certificateDue = now.getTime() + 3_600_000
      this.#services.log.warn({ err: error }, 'No certificate from the cloud yet')
    })
  }

  /** inside: the use case that asks, when there is one. It holds a connection and must not ask for a second. */
  #as<T>(work: (ctx: Ctx) => Promise<T>, inside?: Ctx): Promise<T> {
    const link = this.#link
    if (!link) throw new Error('Not connected to a cloud')
    if (inside) return work(inside)
    return runAs(
      this.#services,
      { companyId: link.companyId, branchId: link.branchId, actor: SYSTEM_ACTOR },
      work,
    )
  }

  #update(values: {
    state?: LinkState
    lastSeenAt?: string
    lastError?: string | null
    copyCursor?: string | null
    clockSkewMs?: number
  }) {
    return this.#as((ctx) =>
      ctx.tx
        .updateTable('platform.syncPeer')
        .set(values)
        .where('id', '=', this.#link?.id ?? '')
        .execute(),
    )
  }

  async #setState(state: LinkState): Promise<void> {
    if (!this.#link || this.#link.state === state) return
    await this.#update({ state })
    this.#link.state = state
    await this.#as((ctx) => ctx.live('sync', { branchId: null }))
  }

  async #noteError(error: Error): Promise<void> {
    if (error instanceof AppError && error.code === 'unknown_server') this.#forgotten = true
    if (error instanceof AppError && error.code === 'released') {
      // The cloud runs this branch again. This server has nothing left to do.
      await this.#setState('replaced')
      return
    }
    this.#services.log.warn({ err: error }, 'Sync with the cloud is waiting')
    if (this.#link) await this.#update({ lastError: error.message }).catch(() => undefined)
  }

  #row(inside?: Ctx) {
    return this.#as(
      ({ tx }) =>
        tx
          .selectFrom('platform.syncPeer')
          .selectAll()
          .where('id', '=', this.#link?.id ?? '')
          .executeTakeFirstOrThrow(),
      inside,
    )
  }

  /** The first copy, and a new one after an update that added tables or columns. */
  async #copy(client: CloudClient): Promise<void> {
    const migrations = String(readMigrations().length)
    let row = await this.#row()
    if (row.version === migrations && !row.copyCursor) return
    for (;;) {
      const page = await client.copy(row.copyCursor)
      await this.#as(async (ctx) => {
        await applyChanges(ctx, this.#peer, page.rows, { copying: true })
        await ctx.tx
          .updateTable('platform.syncPeer')
          .set({
            copyCursor: page.next,
            receivedPosition: row.receivedPosition ?? page.position,
            ...(page.next ? {} : { version: migrations }),
          })
          .where('id', '=', row.id)
          .execute()
      })
      const done = page.next ? Number(page.next.split('/')[0]) : page.tables.length
      this.#copied = { tables: done, of: page.tables.length }
      if (!page.next) return
      row = await this.#row()
    }
  }

  get #peer() {
    const link = this.#link
    if (!link) throw new Error('Not connected to a cloud')
    return { id: link.id, nodeId: link.nodeId }
  }

  async #push(client: CloudClient): Promise<void> {
    const tables = this.#tables
    if (!tables) return
    for (;;) {
      const row = await this.#row()
      const after = row.ackedPosition ?? 0
      const through = await settledThrough(this.#services.db, row.companyId)
      // Something here is still writing. Its changes go with the next round.
      if (through === null) {
        this.#again = true
        return
      }
      const page = await this.#as(({ tx }) =>
        readChanges(tx, tables, { after, through }, { kind: 'cloud', ownNode: this.#services.nodeId }),
      )
      let reached = page.position
      if (page.changes.length > 0) {
        const answer = await client.push({
          from: after,
          to: page.position,
          received: row.receivedPosition,
          changes: page.changes,
        })
        reached = answer.position
        await this.#as(({ tx }) =>
          tx
            .updateTable('platform.syncPeer')
            .set({ pushedPosition: answer.position })
            .where('id', '=', row.id)
            .execute(),
        )
        for (const id of answer.missingFiles) await this.#upload(client, id)
      }
      if (reached !== after) {
        await this.#as(({ tx }) =>
          tx
            .updateTable('platform.syncPeer')
            .set({ ackedPosition: reached })
            .where('id', '=', row.id)
            .execute(),
        )
      }
      if (page.changes.length === 0 && !page.more) return
    }
  }

  async #pull(client: CloudClient): Promise<void> {
    for (;;) {
      const row = await this.#row()
      if (row.receivedPosition === null) return
      const page = await client.pull(row.receivedPosition, row.pushedPosition)
      if (page.state === 'replaced') return this.#setState('replaced')
      if (page.recover) return this.#recover(client, page.recover, page.state)
      if (this.#link?.state === 'releasing' && Date.now() - this.#releasingSince > RELEASE_MS) {
        await this.#setState('live')
      }
      const files = await this.#as(async (ctx) => {
        const { applied } = await applyChanges(ctx, this.#peer, page.changes, {
          unsentAfter: row.ackedPosition,
        })
        await ctx.tx
          .updateTable('platform.syncPeer')
          .set({ receivedPosition: page.position })
          .where('id', '=', row.id)
          .execute()
        return applied.filter((c) => c.table === 'platform.file' && c.op !== 'DELETE').map((c) => c.id)
      })
      this.#download(files)
      if (!page.more && page.changes.length === 0) return
    }
  }

  /**
   * The cloud lost records. Sends it everything held here that a branch's server holds or wrote, then takes a new copy
   * of the cloud's. Interrupted, it starts again: sending a record twice changes nothing.
   */
  async #recover(client: CloudClient, recover: string, cloudState: LinkState): Promise<void> {
    const tables = this.#tables
    const link = this.#link
    if (!tables || !link) return
    let cursor: string | null = null
    do {
      const page: Awaited<ReturnType<typeof copyRows>> = await this.#as(({ tx }) =>
        copyRows(tx, tables, link.branchId, cursor, this.#services.nodeId),
      )
      const { missingFiles } = await client.recover({ recover, changes: page.rows })
      for (const id of missingFiles) await this.#upload(client, id)
      cursor = page.next
    } while (cursor)
    await this.#as((ctx) =>
      ctx.tx
        .updateTable('platform.syncPeer')
        .set({ receivedPosition: null, pushedPosition: null, copyCursor: null, version: null })
        .where('id', '=', link.id)
        .execute(),
    )
    // The backup may be from before the cloud handed the branch over.
    if (cloudState === 'copying' && link.state === 'live') await client.goLive()
    await client.recovered(recover)
    this.#again = true
  }

  /** Everything is here. The cloud hands the branch over, and work starts once its last changes have arrived. */
  async #goLive(client: CloudClient): Promise<void> {
    const { reach } = await client.goLive()
    for (let i = 0; ; i++) {
      await this.#pull(client)
      const { receivedPosition } = await this.#row()
      if (receivedPosition !== null && receivedPosition >= reach) break
      if (i >= 100) throw new AppError(503, 'busy', 'The cloud is still finishing earlier work')
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    await this.#setState('live')
    const all = await this.#as(({ tx }) => tx.selectFrom('platform.file').select('id').execute())
    this.#download(all.map((f) => f.id))
  }

  /** Pictures must be here before the connection is lost, so they are fetched in the background, not when opened. */
  #download(ids: readonly string[]): void {
    const { files, log } = this.#services
    const fetchAll = async () => {
      for (const id of ids) {
        if (!this.#running) return
        if (!(await files.has(id))) await files.read(id)
      }
    }
    fetchAll().catch((error) => log.warn({ err: error }, 'Some pictures are not here yet'))
  }

  async #upload(client: CloudClient, id: string): Promise<void> {
    if (await this.#services.files.has(id)) await client.upload(id, await this.#services.files.read(id))
  }

  async #connect(client: CloudClient): Promise<void> {
    const { clock } = await client.hello(aboutThisServer(this.#services))
    // A wrong clock puts wrong times on invoices. The health page says how far off it is.
    if (clock) await this.#update({ clockSkewMs: this.#services.clock.now().getTime() - Date.parse(clock) })
    const recent = new Date(this.#services.clock.now().getTime() - 60 * 86_400_000).toISOString()
    const own = await this.#as(({ tx }) =>
      tx
        .selectFrom('platform.file')
        .select('id')
        .where('rowNode', '=', this.#services.nodeId)
        .where('createdAt', '>', recent)
        .orderBy('createdAt', 'desc')
        .limit(1_000)
        .execute(),
    )
    for (const id of own.length ? await client.missingFiles(own.map((f) => f.id)) : []) {
      await this.#upload(client, id)
    }
    const socket = new WebSocket(client.socketUrl, { headers: client.headers, handshakeTimeout: 10_000 })
    await new Promise<void>((resolve, reject) => {
      socket.once('open', resolve)
      socket.once('error', (error) =>
        reject(new AppError(503, 'cloud_unreachable', `The cloud cannot be reached: ${error.message}`)),
      )
    })
    this.#socket?.terminate()
    this.#socket = socket
    this.#lastHeard = Date.now()
    this.#tellScreens()
    const watch = setInterval(() => {
      if (Date.now() - this.#lastHeard > SILENCE_MS) socket.terminate()
    }, 5_000)
    socket.on('ping', () => {
      this.#lastHeard = Date.now()
    })
    socket.on('message', (raw) => {
      this.#lastHeard = Date.now()
      const message = readMessage(ToVenue, raw)
      if (message) this.#hear(message)
    })
    socket.on('error', () => socket.terminate())
    socket.on('close', () => {
      clearInterval(watch)
      if (this.#socket === socket) this.#socket = null
      this.#tellScreens()
      this.kick()
    })
  }

  /** Screens in the venue show whether there is a connection. */
  #tellScreens(): void {
    if (!this.#running) return
    this.#as((ctx) => ctx.live('sync', { branchId: null })).catch((error) =>
      this.#services.log.warn({ err: error }, 'Could not tell the screens about the connection'),
    )
  }

  #tell(message: ToCloud): void {
    if (this.online) this.#socket?.send(JSON.stringify(message))
  }

  #hear(message: ToVenue): void {
    const { log } = this.#services
    const failed = (error: unknown) => log.warn({ err: error }, 'Could not handle a message from the cloud')
    if (message.t === 'changes') this.kick()
    else if (message.t === 'live') this.#announce(message.messages).catch(failed)
    else if (message.t === 'request') this.#carryOut(message).catch(failed)
    else this.#release(message.id).catch(failed)
  }

  /** Records first, then the screens. */
  async #announce(messages: readonly LiveMessage[]): Promise<void> {
    this.kick()
    await this.#busy
    const link = this.#link
    if (!link) return
    for (const message of messages) {
      const payload = JSON.stringify({ ...message, companyId: link.companyId, via: link.id })
      await sql`select pg_notify('mf_live', ${payload})`.execute(this.#services.db)
    }
  }

  async #carryOut(message: Extract<ToVenue, { t: 'request' }>): Promise<void> {
    const response = await this.#http.inject({
      method: message.method,
      url: message.url,
      headers: { ...message.headers, ...relayHeaders(message.session) },
      ...(message.body === null ? {} : { payload: message.body as object }),
    })
    this.#tell({
      t: 'answer',
      id: message.id,
      status: response.statusCode,
      contentType: response.headers['content-type']?.toString() ?? null,
      body: response.body,
    })
  }

  /** Hands the branch back: no new work, finish what is open, send everything. */
  async #release(id: string): Promise<void> {
    this.#releasingSince = Date.now()
    await this.#setState('releasing')
    let ok = false
    try {
      for (let i = 0; i < 300; i++) {
        const open = await this.#as(({ tx }) =>
          tx
            .selectFrom('platform.eventDelivery')
            .select('id')
            .where('status', '=', 'pending')
            .limit(1)
            .executeTakeFirst(),
        )
        if (!open) break
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      await this.#busy
      if (this.#client) await this.#push(this.#client)
      ok = true
    } finally {
      this.#tell({ t: 'answer', id, status: ok ? 200 : 500, contentType: null, body: '' })
      if (!ok) await this.#setState('live')
    }
  }

  /** What is still to be sent, for the screens. */
  async unsent(inside?: Ctx): Promise<number> {
    if (!this.#link) return 0
    const { ackedPosition } = await this.#row(inside)
    const { count } = await this.#as(
      ({ tx }) =>
        tx
          .selectFrom('platform.changeLog')
          .select((eb) => eb.fn.countAll<number>().as('count'))
          .where('originNode', '=', this.#services.nodeId)
          .where('seq', '>', ackedPosition ?? 0)
          .executeTakeFirstOrThrow(),
      inside,
    )
    return Number(count)
  }

  async about(inside?: Ctx): Promise<CloudLink> {
    const { db, config } = this.#services
    const row = this.#link ? await this.#row(inside) : null
    const first = (tx: Tx) => tx.selectFrom('identity.company').select('id').limit(1).executeTakeFirst()
    const company = inside ? await first(inside.tx) : await withSystem(db, first)
    return {
      state: this.state,
      online: this.online,
      unsent: await this.unsent(inside),
      lastSeenAt: row?.lastSeenAt ?? null,
      copied: this.state === 'copying' ? this.#copied : null,
      lastError: row?.lastError ?? null,
      isVenueServer: true,
      canLink: (!row && !company) || this.#forgotten,
      forgotten: this.#forgotten,
      cloudUrl: row?.url ?? config.cloudUrl,
    }
  }

  /** This server only works for its own branch, and only while it is in charge of it. */
  gate: BranchGate = async ({ branch }) => {
    const link = this.#link
    if (!link) return false
    if (branch.id !== link.branchId) {
      throw new AppError(
        409,
        'other_branch',
        'This server only works for its own branch. Open the cloud for others.',
      )
    }
    if (link.state === 'live') return false
    throw link.state === 'replaced'
      ? new AppError(409, 'server_replaced', 'This branch runs in the cloud now. Open the cloud to work.')
      : new AppError(503, 'server_starting', 'This server is not ready yet. Try again in a moment.')
  }
}
