import pg from 'pg'
import type { LiveMessage } from './context.ts'

type Listener = (message: LiveMessage & { companyId: string }) => void

/** Passes change messages from the database to open screens, and wakes the event worker. */
export class LiveHub {
  readonly #listeners = new Set<Listener>()
  readonly #wakeups = new Set<() => void>()
  readonly #changes = new Set<(companyId: string) => void>()
  readonly #url: string
  #client: pg.Client | null = null
  #stopped = false
  #retry: NodeJS.Timeout | undefined

  constructor(databaseUrl: string) {
    this.#url = databaseUrl
  }

  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  /** Called with the company whose records changed, when another server should hear about it. */
  onChanges(listener: (companyId: string) => void): () => void {
    this.#changes.add(listener)
    return () => this.#changes.delete(listener)
  }

  onEvents(wake: () => void): () => void {
    this.#wakeups.add(wake)
    return () => this.#wakeups.delete(wake)
  }

  async start(): Promise<void> {
    this.#stopped = false
    const client = new pg.Client({ connectionString: this.#url })
    client.on('notification', ({ channel, payload }) => {
      if (channel === 'mf_events') for (const wake of this.#wakeups) wake()
      else if (channel === 'mf_sync') for (const listener of this.#changes) listener(payload ?? '')
      else if (payload) {
        const message = JSON.parse(payload) as LiveMessage & { companyId: string }
        for (const listener of this.#listeners) listener(message)
      }
    })
    client.on('error', () => this.#reconnect())
    await client.connect()
    await client.query('listen mf_live')
    await client.query('listen mf_events')
    await client.query('listen mf_sync')
    this.#client = client
    for (const wake of this.#wakeups) wake()
  }

  #reconnect(): void {
    this.#client = null
    if (this.#stopped) return
    clearTimeout(this.#retry)
    this.#retry = setTimeout(() => {
      this.start().catch(() => this.#reconnect())
    }, 1_000)
  }

  async stop(): Promise<void> {
    this.#stopped = true
    clearTimeout(this.#retry)
    const client = this.#client
    this.#client = null
    await client?.end()
  }
}
