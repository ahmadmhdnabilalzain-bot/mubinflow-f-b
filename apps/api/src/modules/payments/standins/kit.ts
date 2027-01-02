import type { Callback, Fetch, PayPage } from '../infrastructure/gateway.ts'

/**
 * A stand-in behaves like one payment company, as far as its driver talks to it: it checks the keys, refuses what the
 * company would refuse, remembers payments and refunds, and signs its callbacks the way the company does. One file
 * per company beside this one, named like the driver's. It is written from the same sources as the driver, so it
 * proves that the driver is consistent with them, not that the company agrees.
 */
export interface Standin {
  /** What a venue would type in. Used to connect the driver. */
  values: Record<string, string>
  /** A fresh company with no payments. */
  open(): StandinWorld
}

export interface StandinWorld {
  /** The company's API. */
  send: Fetch
  /** For a company reached by a form the guest's browser posts: the browser posting it. */
  submit?(page: PayPage): void
  /** What the company understood it was asked to take, in fils. */
  askedFils(ref: string): number | null
  /** The guest pays on the company's page. */
  pay(ref: string): void
  /** The guest's card is declined, for good: the page cannot be tried again. */
  decline(ref: string): void
  /**
   * The message the company sends about this payment as it is now, proven as the company proves it. Null: the
   * company sends none.
   */
  callback(ref: string): Callback | null
  /** Everything given back on this payment, in fils. */
  refundedFils(ref: string): number
  /** Every request, to check that nothing went where it should not. */
  requests: StandinRequest[]
}

export interface StandinRequest {
  method: string
  url: URL
  /** Names in lower case. */
  headers: Record<string, string>
  body: string
}

export interface StandinAnswer {
  status?: number
  /** An object is sent as JSON, a text as it is. */
  body: unknown
}

/** A fake network: every request goes to the handler and is kept. */
export function network(handle: (request: StandinRequest) => StandinAnswer) {
  const requests: StandinRequest[] = []
  const send = (async (url: string | URL, init: RequestInit = {}) => {
    const request: StandinRequest = {
      method: init.method ?? 'GET',
      url: new URL(url),
      headers: Object.fromEntries(
        Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]),
      ),
      body: String(init.body ?? ''),
    }
    requests.push(request)
    const answer = handle(request)
    return new Response(typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body), {
      status: answer.status ?? 200,
    })
  }) as unknown as Fetch
  return { requests, send }
}

export const jsonCallback = (body: unknown, headers: Record<string, string> = {}): Callback => ({
  rawBody: typeof body === 'string' ? body : JSON.stringify(body),
  headers: { 'content-type': 'application/json', ...headers },
  query: '',
})
