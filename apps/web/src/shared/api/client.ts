import type { BodyInput, Endpoint, QueryInput, ResponseOf } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details: Record<string, unknown>

  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

const BRANCH_KEY = 'mf.branch'
let branchId = localStorage.getItem(BRANCH_KEY)
export const currentBranchId = () => branchId
export function rememberBranch(id: string): void {
  branchId = id
  localStorage.setItem(BRANCH_KEY, id)
}

/** True while the venue is away and the cloud answers with its own, possibly older, copy. */
let showingCopy = false
const copyListeners = new Set<() => void>()
export const copyState = {
  get: () => showingCopy,
  subscribe(listener: () => void) {
    copyListeners.add(listener)
    return () => copyListeners.delete(listener)
  },
}
function noteCopy(next: boolean): void {
  if (showingCopy === next) return
  showingCopy = next
  for (const listener of copyListeners) listener()
}

export interface CallOptions<E> {
  params?: Record<string, string> | undefined
  query?: QueryInput<E> | undefined
  body?: BodyInput<E> | undefined
  approvalToken?: string | undefined
  /** Keep the same key when sending the same thing again, so it only happens once. */
  requestKey?: string | undefined
  signal?: AbortSignal | undefined
  /** Finish sending even though the page is being left. */
  keepalive?: boolean | undefined
}

/** The address of one call, as the server sees it. */
export function pathOf(endpoint: Endpoint, params: Record<string, string> | undefined): string {
  return endpoint.path.replace(/:(\w+)/g, (_, name: string) => {
    const value = params?.[name]
    if (!value) throw new Error(`Missing "${name}" for ${endpoint.path}`)
    return encodeURIComponent(value)
  })
}

/** New records on their way, by what they say. */
const sendings = new Map<string, Promise<unknown>>()

/**
 * Calls one API operation. Types come from the shared contract.
 *
 * A new record that is already on its way is not asked for a second time: two taps on "Take payment" or "Create"
 * that come before the screen has drawn anything make one bill. Only what is new in a collection, which is a path
 * without an id. Whatever is done to a thing that exists is sent every time: a second drink, a second payment.
 */
export function call<E extends Endpoint>(endpoint: E, options: CallOptions<E> = {}): Promise<ResponseOf<E>> {
  const makesNew = endpoint.method === 'POST' && !endpoint.path.includes('/:')
  if (!makesNew || options.signal) return send(endpoint, options)
  const { body, approvalToken, requestKey } = options
  const said = JSON.stringify([endpoint.path, branchId, body, approvalToken, requestKey])
  const underway = sendings.get(said)
  if (underway) return underway as Promise<ResponseOf<E>>
  const sending = send(endpoint, options)
  sendings.set(said, sending)
  const done = () => sendings.delete(said)
  sending.then(done, done)
  return sending
}

async function send<E extends Endpoint>(endpoint: E, options: CallOptions<E> = {}): Promise<ResponseOf<E>> {
  const path = pathOf(endpoint, options.params)
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries((options.query ?? {}) as Record<string, unknown>)) {
    if (value !== undefined && value !== null && value !== '') query.set(key, String(value))
  }
  const headers: Record<string, string> = {}
  if (branchId) headers['x-branch-id'] = branchId
  if (options.body !== undefined) headers['content-type'] = 'application/json'
  if (options.approvalToken) headers['x-approval'] = options.approvalToken
  if (endpoint.method !== 'GET') headers['idempotency-key'] = options.requestKey ?? newId()

  let response: Response
  try {
    response = await fetch(`/api${path}${query.size ? `?${query}` : ''}`, {
      method: endpoint.method,
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      ...(options.signal ? { signal: options.signal } : {}),
      ...(options.keepalive ? { keepalive: true } : {}),
    })
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error
    throw new ApiError(0, 'network', 'No connection to the server')
  }
  if (endpoint.scope === 'branch' && response.ok) noteCopy(response.headers.get('x-mf-copy') === 'true')
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const e = data?.error ?? {}
    throw new ApiError(response.status, e.code ?? 'unexpected', e.message ?? response.statusText, e.details)
  }
  return data
}

/** Uploads a picture or document and returns its id. */
export async function uploadFile(
  file: File,
  options: {
    origin?: 'own_photo' | 'enhanced_photo' | 'licensed_photo' | 'document'
    isPublic?: boolean
  } = {},
): Promise<{ id: string; mime: string }> {
  const form = new FormData()
  form.append('file', file)
  const query = new URLSearchParams({
    origin: options.origin ?? 'own_photo',
    public: String(options.isPublic ?? false),
  })
  const response = await fetch(`/api/files?${query}`, { method: 'POST', body: form })
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    throw new ApiError(
      response.status,
      data?.error?.code ?? 'unexpected',
      data?.error?.message ?? 'Upload failed',
    )
  }
  return data
}

export const fileUrl = (id: string, width?: number) => `/api/files/${id}${width ? `?w=${width}` : ''}`

type Listed<E> = ResponseOf<E> extends { items: (infer T)[] } ? T : never

/** Every row of a list that comes in pages, for files that have to be complete. */
export async function callAll<E extends Endpoint>(
  endpoint: E,
  query: Omit<QueryInput<E>, 'limit' | 'cursor'>,
): Promise<Listed<E>[]> {
  const all: Listed<E>[] = []
  let cursor: string | null = null
  do {
    const page = (await call(endpoint, {
      query: { ...query, limit: 200, ...(cursor ? { cursor } : {}) } as QueryInput<E>,
    })) as { items: Listed<E>[]; nextCursor: string | null }
    all.push(...page.items)
    cursor = page.nextCursor
  } while (cursor)
  return all
}
