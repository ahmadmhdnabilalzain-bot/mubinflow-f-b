/** How the simulated screens and phones talk to the server, with a stopwatch on every request. */
import type { BodyInput, Endpoint, QueryInput, ResponseOf } from '@mubinflow/contracts'

export class Refused extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, what: string) {
    super(`${what}: ${status} ${code}`)
    this.status = status
    this.code = code
  }
}

/** Times and refusals of every operation, by method and path. */
export class Stopwatch {
  readonly times = new Map<string, number[]>()
  readonly refusals = new Map<string, number>()
  requests = 0
  /** Nothing is counted while the venue is being set up. */
  running = false

  took(name: string, ms: number): void {
    if (!this.running) return
    this.requests += 1
    const list = this.times.get(name)
    if (list) list.push(ms)
    else this.times.set(name, [ms])
  }

  refused(name: string, status: number, code: string): void {
    if (!this.running) return
    const key = `${name} -> ${status} ${code}`
    this.refusals.set(key, (this.refusals.get(key) ?? 0) + 1)
  }

  /** One line per operation, slowest first. */
  table(): { name: string; count: number; p50: number; p95: number; max: number }[] {
    const at = (sorted: number[], share: number) =>
      sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0
    return [...this.times]
      .map(([name, all]) => {
        const sorted = all.toSorted((a, b) => a - b)
        return { name, count: sorted.length, p50: at(sorted, 0.5), p95: at(sorted, 0.95), max: at(sorted, 1) }
      })
      .toSorted((a, b) => b.p95 - a.p95)
  }
}

export interface Identity {
  token?: string
  deviceToken?: string
  branchId?: string
  /** A guest phone keeps its session in a cookie. */
  cookie?: string
  /** The address a phone comes from. The server counts public requests by it. */
  address?: string
}

interface Options<E> {
  params?: Record<string, string>
  query?: QueryInput<E>
  body?: BodyInput<E>
  /** The same key means the same thing sent again. */
  key?: string
}

/** One server process, or a way to pick between several by the address that is asked for. */
export type Address = string | ((path: string) => string)

export const addressOf = (base: Address, path: string) => (typeof base === 'string' ? base : base(path))

export class Caller {
  readonly who: Identity
  readonly #base: Address
  readonly #watch: Stopwatch

  constructor(base: Address, watch: Stopwatch, who: Identity) {
    this.#base = base
    this.#watch = watch
    this.who = who
  }

  async call<E extends Endpoint>(endpoint: E, options: Options<E> = {}): Promise<ResponseOf<E>> {
    const name = `${endpoint.method} ${endpoint.path}`
    const path = endpoint.path.replace(/:(\w+)/g, (_, part: string) => options.params?.[part] ?? '')
    const query = new URLSearchParams(options.query as Record<string, string> | undefined)
    const { token, deviceToken, branchId, cookie, address } = this.who
    const headers: Record<string, string> = { 'accept-encoding': 'gzip' }
    if (token) headers.authorization = `Bearer ${token}`
    if (deviceToken) headers['x-device-token'] = deviceToken
    if (branchId) headers['x-branch-id'] = branchId
    if (cookie) headers.cookie = cookie
    if (address) headers['x-forwarded-for'] = address
    if (options.body !== undefined) headers['content-type'] = 'application/json'
    if (endpoint.method !== 'GET') headers['idempotency-key'] = options.key ?? crypto.randomUUID()
    const from = performance.now()
    const url = `${addressOf(this.#base, `/api${path}`)}/api${path}`
    const response = await fetch(`${url}${query.size ? `?${query}` : ''}`, {
      method: endpoint.method,
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    })
    const data = await response.json().catch(() => null)
    this.#watch.took(name, performance.now() - from)
    const set = response.headers.get('set-cookie')
    if (set) this.who.cookie = set.split(';')[0] ?? ''
    if (!response.ok) {
      const code = data?.error?.code ?? 'unexpected'
      this.#watch.refused(name, response.status, code)
      throw new Refused(response.status, code, name)
    }
    return data
  }
}
