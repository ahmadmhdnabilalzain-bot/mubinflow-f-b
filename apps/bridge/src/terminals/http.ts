import { NotPrinted } from '../printer.ts'
import type { Result } from '../types.ts'

/** No answer, or one nobody can read: what happened is not known. */
export class NoAnswer extends Error {}
/** The other side answered and said no. Nothing happened. */
export class Refused extends Error {
  readonly status: number
  readonly body: unknown
  constructor(message: string, status: number, body: unknown) {
    super(message)
    this.status = status
    this.body = body
  }
}

/** Nothing reached the machine, so nothing can have been charged. */
export const neverSent = (message: string) => new NotPrinted(message)

const NEVER_LEFT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH'])

/** Whether a failed request is known not to have left this computer. */
export const notDelivered = (error: unknown): boolean => {
  const cause = (error as { cause?: { code?: string } }).cause
  return cause?.code !== undefined && NEVER_LEFT.has(cause.code)
}

/** One request with a time limit, answered in JSON. Throws Refused, NoAnswer or NotPrinted. */
export async function askJson(
  send: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs = 20_000,
): Promise<Record<string, unknown>> {
  let response: Response
  try {
    response = await send(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })
  } catch (error) {
    if (notDelivered(error)) throw neverSent(`No connection to ${new URL(url).host}`)
    throw new NoAnswer(`No answer from ${new URL(url).host}`)
  }
  const text = await response.text().catch(() => '')
  let body: unknown = null
  try {
    body = JSON.parse(text)
  } catch {
    body = null
  }
  // The answer is not put in the message: it may repeat what we sent, keys included, and messages are logged.
  if (response.status >= 500 || response.status === 429 || response.status === 408) {
    throw new NoAnswer(`${new URL(url).host} answered ${response.status}`)
  }
  if (!response.ok)
    throw new Refused(`${new URL(url).host} answered ${response.status}`, response.status, body)
  if (body === null || typeof body !== 'object') {
    throw new NoAnswer(`${new URL(url).host} answered something unreadable`)
  }
  return body as Record<string, unknown>
}

/**
 * Asks until the other side says how a payment ended: ask() gives null while it does not know yet. A question that
 * gets no answer is asked again. At the end of the tries nothing is concluded: a person looks.
 */
export async function untilKnown(
  sleep: (ms: number) => Promise<void>,
  tries: number,
  ask: () => Promise<Result | null>,
): Promise<Result> {
  for (let i = 0; i < tries; i++) {
    const known = await ask().catch(() => null)
    if (known) return known
    if (i < tries - 1) await sleep(2_000)
  }
  return { result: 'unsure', error: 'no_answer' }
}

/** Fils as the decimal number of dirhams that most services want. */
export const dirhams = (fils: number) => Number((fils / 100).toFixed(2))
export const filsOf = (amount: number) => Math.round(amount * 100)
