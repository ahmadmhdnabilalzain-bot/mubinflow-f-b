/**
 * A payment company, seen from here. Each restaurant connects its own account, so the money goes straight to it.
 * Amounts are fils. Nothing is believed about a payment until the gateway itself said so: by a signed webhook or
 * by answering status().
 */
export interface PaymentGateway {
  readonly name: 'ziina' | 'stripe' | 'test'
  createPayment(input: NewGatewayPayment): Promise<{ ref: string; payUrl: string }>
  status(ref: string): Promise<GatewayStatus>
  /** Closes the payment page so it cannot be paid any more. Returns what state it is in now. */
  cancel(ref: string): Promise<GatewayStatus>
  /**
   * Sends money back. The same refundId sent again must not pay twice. Throwing GatewayUnreachable means nobody
   * knows whether it happened.
   */
  refund(input: {
    ref: string
    refundId: string
    amountFils: number
  }): Promise<{ state: 'done' | 'failed'; ref: string }>
  /** Reads a webhook. Throws BadSignature when it was not signed with the secret. Null: a message of no interest. */
  readWebhook(
    rawBody: string,
    headers: Record<string, string | string[] | undefined>,
    secret: string,
    now: Date,
  ): GatewayNews | null
}

export interface NewGatewayPayment {
  /** Ours. Also the key that makes a repeated request harmless. */
  paymentId: string
  /** Everything the guest pays, tip included. */
  amountFils: number
  tipFils: number
  description: string
  successUrl: string
  cancelUrl: string
  language: 'en' | 'ar'
  expiresAt: Date
}

export interface GatewayStatus {
  state: 'pending' | 'paid' | 'failed'
  /** What was actually paid, when the gateway says. */
  amountFils: number | null
}

export interface GatewayNews extends GatewayStatus {
  /** The same for a message that is delivered again. */
  eventId: string
  ref: string
}

/** The gateway did not answer, or answered with nonsense: the outcome is not known. */
export class GatewayUnreachable extends Error {}
/** The gateway answered and said no. Nothing happened. */
export class GatewayRefused extends Error {}
export class BadSignature extends Error {}

export type Fetch = typeof fetch

/** One request with a time limit. Returns the parsed body, or throws one of the errors above. */
export async function callGateway(
  send: Fetch,
  url: string,
  init: RequestInit & { headers: Record<string, string> },
): Promise<Record<string, unknown>> {
  let response: Response
  try {
    response = await send(url, { ...init, signal: AbortSignal.timeout(10_000) })
  } catch (error) {
    throw new GatewayUnreachable(`No answer from ${new URL(url).host}: ${(error as Error).message}`)
  }
  const text = await response.text().catch(() => '')
  if (response.status >= 500) throw new GatewayUnreachable(`${new URL(url).host} answered ${response.status}`)
  if (!response.ok)
    throw new GatewayRefused(`${new URL(url).host} answered ${response.status}: ${text.slice(0, 300)}`)
  try {
    return JSON.parse(text) as Record<string, unknown>
  } catch {
    throw new GatewayUnreachable(`${new URL(url).host} answered something unreadable`)
  }
}
