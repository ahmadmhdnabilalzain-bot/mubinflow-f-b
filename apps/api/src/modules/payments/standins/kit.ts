import type { Callback, Fetch, GatewayCompany, PayPage } from '../infrastructure/gateway.ts'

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
  /** For a form sent encrypted: the same form with its contents changed, as a faulty driver would have sent them. */
  altered?(page: PayPage, change: (text: string) => string): PayPage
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

/** One payment through a stand-in: what status() says about the card once it is paid. Before that, it says none. */
export async function cardThatPaid(company: GatewayCompany, standin: Standin) {
  const world = standin.open()
  const now = new Date('2027-01-01T09:00:00Z')
  const gateway = company.connect({ values: standin.values, testMode: true }, { send: world.send, now })
  const created = await gateway.createPayment({
    paymentId: '0192f0c1-0000-7000-8000-000000000001',
    amountFils: 12_345,
    tipFils: 0,
    description: 'Bill 12',
    successUrl: 'https://venue.example/ok',
    cancelUrl: 'https://venue.example/no',
    returnUrl: 'https://venue.example/back',
    notifyUrl: 'https://venue.example/hook',
    language: 'en',
    expiresAt: new Date(now.getTime() + 31 * 60_000),
    phone: '+971501234567',
  })
  if ('page' in created) world.submit?.(created.page)
  if ((await gateway.status(created.ref)).card) throw new Error('A card before anything was paid')
  world.pay(created.ref)
  return (await gateway.status(created.ref)).card
}
