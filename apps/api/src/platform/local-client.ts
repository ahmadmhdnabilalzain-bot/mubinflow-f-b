import type { BodyInput, Endpoint, QueryInput, ResponseOf } from '@mubinflow/contracts'
import type { App } from '../app.ts'

interface CallOptions<E> {
  params?: Record<string, string>
  query?: QueryInput<E>
  body?: BodyInput<E>
  branchId?: string
  approval?: string
  idempotencyKey?: string
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details: unknown
  constructor(status: number, code: string, message: string, details: unknown) {
    super(`${status} ${code}: ${message}`)
    this.status = status
    this.code = code
    this.details = details
  }
}

/** Someone talking to this server through its contract, with their own session but without a network. */
export class Client {
  readonly #app: App
  token: string | undefined
  deviceToken: string | undefined
  branchId: string | undefined
  readonly companyId: string | undefined

  constructor(
    app: App,
    init: { token?: string; deviceToken?: string; branchId?: string; companyId?: string } = {},
  ) {
    this.#app = app
    this.token = init.token
    this.deviceToken = init.deviceToken
    this.branchId = init.branchId
    this.companyId = init.companyId
  }

  async call<E extends Endpoint>(endpoint: E, options: CallOptions<E> = {}): Promise<ResponseOf<E>> {
    let url = `/api${endpoint.path}`
    for (const [key, value] of Object.entries(options.params ?? {})) url = url.replace(`:${key}`, value)
    const branchId = options.branchId ?? this.branchId
    const response = await this.#app.http.inject({
      method: endpoint.method,
      url,
      ...(options.query ? { query: options.query as Record<string, string> } : {}),
      ...(options.body === undefined ? {} : { payload: options.body as object }),
      headers: {
        ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
        ...(this.deviceToken ? { 'x-device-token': this.deviceToken } : {}),
        ...(branchId ? { 'x-branch-id': branchId } : {}),
        ...(options.approval ? { 'x-approval': options.approval } : {}),
        ...(options.idempotencyKey ? { 'idempotency-key': options.idempotencyKey } : {}),
      },
    })
    const body = response.body ? response.json() : undefined
    if (response.statusCode >= 400) {
      throw new ApiError(response.statusCode, body?.error?.code, body?.error?.message, body?.error?.details)
    }
    return body
  }
}
