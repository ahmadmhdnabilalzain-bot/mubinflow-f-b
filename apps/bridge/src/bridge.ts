import { hostname } from 'node:os'
import { Journal, Notes } from './journal.ts'
import { buzz } from './pager.ts'
import { NotPrinted, print } from './printer.ts'
import { weigh } from './scale.ts'
import { type Terminal, terminalFor, testTerminal } from './terminal.ts'
import type { Found, Job, Result } from './types.ts'

export const VERSION = '0.1.0'
const HELLO_MS = 20_000
const LOOK_MS = 5 * 60_000
const POLL_MS = 2_000

export interface BridgeOptions {
  server: string
  token: string
  /** Where the journal is kept. */
  dir: string
  discover?: () => Promise<Found[]>
  terminal?: Terminal
  log?: (message: string) => void
}

/** The loop: ask the server for work, do it once, say how it went. Printers work side by side, one page at a time each. */
export class Bridge {
  readonly #options: BridgeOptions
  readonly #journal: Journal
  readonly #notes: Notes
  readonly #terminal: Terminal
  readonly #queues = new Map<string, Promise<void>>()
  readonly #busy = new Set<string>()
  #found: Found[] = []
  #running = false
  #wake: (() => void) | null = null
  #socket: WebSocket | null = null
  #loop: Promise<void> | null = null

  constructor(options: BridgeOptions) {
    this.#options = options
    this.#journal = new Journal(options.dir)
    this.#notes = new Notes(options.dir)
    this.#terminal = options.terminal ?? testTerminal()
  }

  async #post<T>(path: string, body?: unknown): Promise<T> {
    const response = await fetch(`${this.#options.server}/api${path}`, {
      method: 'POST',
      headers: {
        'x-device-token': this.#options.token,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(30_000),
    })
    if (!response.ok) throw new Error(`${path} answered ${response.status}`)
    return (await response.json()) as T
  }

  async hello(): Promise<void> {
    await this.#post('/devices/bridge/hello', {
      version: VERSION,
      host: hostname(),
      platform: process.platform,
      found: this.#found,
    })
  }

  async look(): Promise<void> {
    this.#found = (await this.#options.discover?.()) ?? []
  }

  /** Takes what is waiting and starts on it. Resolves when the taken work is handed to the printers. */
  async poll(): Promise<number> {
    const { jobs } = await this.#post<{ jobs: Job[] }>('/devices/bridge/jobs')
    let started = 0
    for (const job of jobs) {
      if (this.#busy.has(job.id)) continue
      this.#busy.add(job.id)
      started += 1
      // A cancellation must not wait behind the sale it cancels.
      const line =
        job.kind === 'terminal_cancel'
          ? job.id
          : `${job.connection}:${job.address}:${job.provider}:${JSON.stringify(job.fields ?? {})}`
      const next = (this.#queues.get(line) ?? Promise.resolve()).then(() => this.#handle(job))
      this.#queues.set(line, next)
    }
    return started
  }

  /** Until everything taken is done and reported. */
  async idle(): Promise<void> {
    await Promise.all(this.#queues.values())
  }

  async #handle(job: Job): Promise<void> {
    try {
      const key = `${job.id}:${job.attempt}`
      const before = this.#journal.of(key)
      let result: Result
      if (before) result = before
      else if (before === null) {
        // Started before a restart. Doing it again could print or charge twice.
        result = { result: 'unsure', error: 'interrupted' }
        this.#journal.finished(key, result)
      } else {
        this.#journal.started(key)
        result = await this.#perform(job)
        this.#journal.finished(key, result)
      }
      await this.#post(`/devices/bridge/jobs/${job.id}/result`, result)
    } catch (error) {
      // The server gives the job again, and the journal knows what happened.
      this.#options.log?.(`Job ${job.id}: ${(error as Error).message}`)
    } finally {
      this.#busy.delete(job.id)
    }
  }

  async #perform(job: Job): Promise<Result> {
    try {
      if (job.kind === 'weigh') return { result: 'done', grams: await weigh(job.connection, job.address) }
      if (job.kind.startsWith('terminal_')) {
        const terminal = terminalFor(
          job.provider,
          { address: job.address, values: job.fields ?? {}, testMode: job.testMode ?? false },
          this.#terminal,
          { notes: this.#notes, server: this.#options.server },
        )
        const reference = job.attemptId ?? ''
        if (job.kind === 'terminal_sale') return await terminal.sale(reference, job.amountFils ?? 0)
        if (job.kind === 'terminal_cancel') return await terminal.cancel(reference)
        return await terminal.inquire(reference)
      }
      if (job.kind === 'page') {
        await buzz(job.connection, job.address, job.buzzer ?? 0)
        return { result: 'done', status: 'ok' }
      }
      const status = await print(job.connection, job.address, Buffer.from(job.bytes ?? '', 'base64'))
      return { result: 'done', status: status === 'unknown' ? 'ok' : status }
    } catch (error) {
      const message = (error as Error).message.slice(0, 300)
      this.#options.log?.(message)
      return error instanceof NotPrinted
        ? { result: 'failed', error: message, status: error.status }
        : { result: 'unsure', error: message }
    }
  }

  /** The server says at once when there is something to print. Asking every two seconds covers a lost line. */
  #listen(): void {
    const url = `${this.#options.server.replace(/^http/, 'ws')}/api/live`
    // Node's WebSocket takes headers in this place; the type of the browser's does not say so.
    const socket = new WebSocket(url, {
      headers: { 'x-device-token': this.#options.token },
    } as unknown as string[])
    this.#socket = socket
    socket.onmessage = (event) => {
      if (String(event.data).includes('"printing"')) this.#wake?.()
    }
    socket.onerror = () => {}
    socket.onclose = () => {
      if (this.#running) setTimeout(() => this.#running && this.#listen(), 5_000).unref()
    }
  }

  start(): void {
    this.#running = true
    this.#listen()
    this.#loop = this.#run()
  }

  async #run(): Promise<void> {
    let helloAt = 0
    let lookAt = 0
    let down = false
    while (this.#running) {
      try {
        if (Date.now() - lookAt >= LOOK_MS) {
          lookAt = Date.now()
          await this.look()
          helloAt = 0
        }
        if (Date.now() - helloAt >= HELLO_MS) {
          await this.hello()
          helloAt = Date.now()
        }
        await this.poll()
        if (down) this.#options.log?.('Connected again')
        down = false
      } catch (error) {
        if (!down) this.#options.log?.(`No connection: ${(error as Error).message}`)
        down = true
      }
      if (!this.#running) return
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, POLL_MS)
        this.#wake = () => {
          clearTimeout(timer)
          resolve()
        }
      })
    }
  }

  async stop(): Promise<void> {
    this.#running = false
    this.#wake?.()
    this.#socket?.close()
    await this.#loop
    await this.idle()
  }
}

/** Trades the code shown on the hardware page for this computer's own key. */
export async function pair(server: string, code: string): Promise<{ token: string; name: string }> {
  const response = await fetch(`${server}/api/identity/devices/pair`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code }),
  })
  if (!response.ok) throw new Error('The code is not right or has expired')
  const data = (await response.json()) as { deviceToken: string; device: { name: string; kind: string } }
  if (data.device.kind !== 'bridge')
    throw new Error('This code is for a screen. Add a bridge and use its code.')
  return { token: data.deviceToken, name: data.device.name }
}
