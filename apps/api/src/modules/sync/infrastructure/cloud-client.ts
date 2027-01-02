import {
  CertificateAnswer,
  type CertificateRequest,
  CopyPage,
  type PairRequest,
  PairResponse,
  PullPage,
  type PushRequest,
  PushResponse,
  type RecoverRequest,
  type ServerHello,
} from '@mubinflow/contracts'
import { z } from 'zod'
import { AppError } from '../../../platform/errors.ts'

const TIMEOUT_MS = 30_000
const State = z.object({
  state: z.enum(['copying', 'live', 'releasing', 'replaced']),
  /** The cloud's time. An older cloud does not say. */
  clock: z.string().optional(),
})

/** Requests from a venue server to the cloud. */
export class CloudClient {
  readonly #url: string
  readonly #token: string | null

  constructor(url: string, token: string | null) {
    this.#url = `${url.replace(/\/$/, '')}/api/sync/node`
    this.#token = token
  }

  get socketUrl(): string {
    return `${this.#url.replace(/^http/, 'ws')}/line`
  }

  get headers(): Record<string, string> {
    return this.#token ? { authorization: `Bearer ${this.#token}` } : {}
  }

  async #fetch(path: string, init: RequestInit = {}): Promise<Response> {
    let response: Response
    try {
      response = await fetch(`${this.#url}${path}`, {
        ...init,
        headers: { ...this.headers, ...(init.headers as Record<string, string>) },
        signal: init.signal ?? AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch (error) {
      throw new AppError(503, 'cloud_unreachable', `The cloud cannot be reached: ${(error as Error).message}`)
    }
    if (response.ok) return response
    const body = (await response.json().catch(() => null)) as {
      error?: { code?: string; message?: string }
    } | null
    throw new AppError(
      response.status,
      body?.error?.code ?? 'cloud_error',
      body?.error?.message ?? `The cloud answered ${response.status}`,
    )
  }

  async #post<S extends z.ZodType>(
    path: string,
    body: unknown,
    answer: S,
    timeout = TIMEOUT_MS,
  ): Promise<z.output<S>> {
    const response = await this.#fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    })
    return answer.parse(await response.json())
  }

  pair = (request: z.input<typeof PairRequest>) => this.#post('/pair', request, PairResponse)
  hello = (about: z.input<typeof ServerHello>) => this.#post('/hello', about, State)
  push = (request: z.input<typeof PushRequest>) => this.#post('/push', request, PushResponse)
  goLive = () => this.#post('/live', {}, z.object({ reach: z.int() }))
  recover = (request: z.input<typeof RecoverRequest>) =>
    this.#post('/recover', request, z.object({ missingFiles: z.array(z.uuid()) }))
  recovered = (recover: string) => this.#post('/recovered', { recover }, z.object({ ok: z.literal(true) }))
  /** An authority may take a few minutes to check a name. */
  certificate = (request: z.input<typeof CertificateRequest>) =>
    this.#post('/certificate', request, CertificateAnswer, 5 * 60_000)
  missingFiles = (ids: string[]) => this.#post('/files/missing', { ids }, z.array(z.uuid()))

  async copy(cursor: string | null) {
    const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''
    return CopyPage.parse(await (await this.#fetch(`/copy${query}`)).json())
  }

  /** confirmed: how far the cloud has said it holds our changes. An older cloud ignores it. */
  async pull(after: number, confirmed: number | null) {
    const query = `after=${after}${confirmed === null ? '' : `&confirmed=${confirmed}`}`
    return PullPage.parse(await (await this.#fetch(`/pull?${query}`)).json())
  }

  async download(id: string): Promise<Buffer | null> {
    try {
      return Buffer.from(await (await this.#fetch(`/files/${id}`)).arrayBuffer())
    } catch (error) {
      if (error instanceof AppError && error.status === 404) return null
      throw error
    }
  }

  async upload(id: string, data: Buffer): Promise<void> {
    await this.#fetch(`/files/${id}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: new Uint8Array(data),
    })
  }
}
