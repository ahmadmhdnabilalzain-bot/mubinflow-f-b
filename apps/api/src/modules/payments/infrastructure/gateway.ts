import type { Ctx } from '../../../platform/context.ts'
import type { CardSeen } from './card.ts'

/**
 * A payment company, seen from here. Each restaurant connects its own account, so the money goes straight to it.
 * One file in gateways/ declares one company; registry.ts finds them. Amounts are fils. Nothing is believed about a
 * payment until the company itself said so: by a proven callback or by answering status().
 */
export interface GatewayCompany {
  /** Lower case, digits and "_". Stored with every payment: never change it. */
  id: string
  name: Words
  /**
   * card: takes the money of a bill. pay_later (instalments) and bank (straight from the guest's bank app) are
   * offered beside it.
   */
  kind: 'card' | 'pay_later' | 'bank'
  /** The guest gives a mobile number first: this company needs it. */
  asksPhone?: boolean
  /** What the venue types in, from its own account with the company. */
  fields: AccountField[]
  /** Where requests go. A company with one address for both tells them apart by the keys. */
  addresses: { test: string; live: string }
  can: Capabilities
  /**
   * False until somebody has tried this driver with a real account: the owner is told so. Also false when a part
   * of the interface could not be confirmed from the company's own documents or library.
   */
  confirmed: boolean
  /** Where the interface was taken from, with the date it was read. */
  sources: string[]
  /** Its "paid" callback does not name the card, and asking about the payment does. */
  cardOnlyWhenAsked?: boolean
  /** What the company wants to read back when it calls us. Without it: {"ok":true}. */
  callbackAnswer?: Record<string, string>
  /** Only offered outside a live system. */
  practice?: boolean
  connect(account: GatewayAccount, deps: GatewayDeps): PaymentGateway
}

export interface Words {
  en: string
  ar: string
}

export interface AccountField {
  /** "secretKey" and "webhookSecret" are the two every account had before there were fields. */
  key: string
  label: Words
  hint?: Words
  secret: boolean
  /** pay: nothing works without it. callback: payments work, and are only heard of by asking. */
  need: 'pay' | 'callback' | 'optional'
  /** A fixed choice instead of typing, such as a region. */
  options?: { value: string; label: Words }[]
  /**
   * A regular expression the whole value must fit. Only where the company's own documents or library show the shape:
   * a wrong guess would turn a real key away.
   */
  shape?: string
  /** Made up by us when the account is saved, never typed. */
  generated?: boolean
}

export interface Capabilities {
  hostedPage: boolean
  refunds: 'full_and_part' | 'full' | 'none'
  /** Sending the same refund again is known to pay nothing twice. Otherwise it is never sent again by itself. */
  repeatableRefunds: boolean
  holdAndCapture: boolean
  wallets: ('apple_pay' | 'google_pay' | 'samsung_pay')[]
  payByLink: boolean
  /** How we hear of a payment. Every company is also asked. */
  news: 'webhook' | 'polling'
  /** The venue enters our address in the company's dashboard. Otherwise it is sent with each payment. */
  webhookByHand?: boolean
  payLater: boolean
}

export interface GatewayAccount {
  values: Record<string, string>
  testMode: boolean
}

export interface GatewayDeps {
  send: Fetch
  now: Date
  /** Only for the practice company, which keeps its "other side" in our database. */
  ctx?: Ctx
  guestUrl?: string
}

export interface PaymentGateway {
  createPayment(input: NewGatewayPayment): Promise<CreatedPayment>
  status(ref: string): Promise<GatewayStatus>
  /** Closes the payment page so it cannot be paid any more. Returns what state it is in now. */
  cancel(ref: string): Promise<GatewayStatus>
  /**
   * Sends money back. Throwing GatewayUnreachable means nobody knows whether it happened.
   */
  refund(input: {
    ref: string
    refundId: string
    amountFils: number
  }): Promise<{ state: 'done' | 'failed'; ref: string }>
  /**
   * Reads a callback. Throws BadSignature when it cannot be proven and asking again is not possible. askAgain: the
   * message is not proof of anything, only a reason to ask about this payment. Null: a message of no interest.
   */
  readCallback(message: Callback, now: Date): GatewayNews | { ref: string; askAgain: true } | null
  /** A harmless request that fails when the keys are wrong. Throws the errors below. */
  check(): Promise<void>
}

export interface Callback {
  /** The exact bytes as text. Empty for a GET. */
  rawBody: string
  headers: Record<string, string | string[] | undefined>
  /** The part of the address after "?", without it. */
  query: string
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
  /** An address of the server that takes a GET or a POST and sends the guest on to successUrl. */
  returnUrl: string
  /** Where the company sends its callbacks. */
  notifyUrl: string
  language: 'en' | 'ar'
  expiresAt: Date
  /** The guest's mobile number, such as "+971501234567", for the companies that ask for it. */
  phone?: string
}

/** Where the guest pays: an address, or a form their browser must send, or the company's own form drawn by a script. */
export type CreatedPayment = { ref: string } & ({ payUrl: string } | { page: PayPage })

export type PayPage =
  | { kind: 'post'; action: string; fields: Record<string, string> }
  | { kind: 'widget'; script: string; brands: string }

export interface GatewayStatus {
  state: 'pending' | 'paid' | 'failed'
  /** What was actually paid, when the company says. */
  amountFils: number | null
  /** The currency the company says it was, when it says. Anything but AED is never booked. */
  currency?: string | null
  /** Our payment number as the company's answer carries it, when it does. Another one is never booked. */
  reference?: string | null
  /** The card that paid, when the company says which. */
  card?: CardSeen | undefined
}

/** Whether a company's answer is about this payment. Companies cut long references and drop the dashes. */
export function sameReference(reference: string | null | undefined, paymentId: string): boolean {
  if (!reference) return true
  const plain = (text: string) => text.replaceAll('-', '').toLowerCase()
  const [theirs, ours] = [plain(reference), plain(paymentId)]
  return theirs === ours || (theirs.length >= 20 && ours.startsWith(theirs))
}

export interface GatewayNews extends GatewayStatus {
  /** The same for a message that is delivered again. */
  eventId: string
  ref: string
}

/** The company did not answer, or answered with nonsense: the outcome is not known. */
export class GatewayUnreachable extends Error {}
/** The company answered and said no. Nothing happened. */
export class GatewayRefused extends Error {
  readonly status: number | null
  constructor(message: string, status: number | null = null) {
    super(message)
    this.status = status
  }
}
export class BadSignature extends Error {}

export type Fetch = typeof fetch

/** One request with a time limit. Returns the text of the answer, or throws one of the errors above. */
export async function requestGateway(
  send: Fetch,
  url: string,
  init: RequestInit & { headers: Record<string, string> },
): Promise<string> {
  let response: Response
  try {
    // A company's API has no reason to send us elsewhere, and our keys would go along.
    response = await send(url, { redirect: 'error', ...init, signal: AbortSignal.timeout(10_000) })
  } catch (error) {
    // Not the message: a key with a line break in it is quoted whole there, and messages are logged.
    const { name, cause } = error as Error & { cause?: { code?: string } }
    throw new GatewayUnreachable(`No answer from ${new URL(url).host}: ${cause?.code ?? name}`)
  }
  const text = await response.text().catch(() => '')
  if (response.status >= 500 || response.status === 429) {
    throw new GatewayUnreachable(`${new URL(url).host} answered ${response.status}`)
  }
  // The answer is not put in the message: it may repeat what we sent, keys included, and messages are logged.
  if (!response.ok) {
    throw new GatewayRefused(`${new URL(url).host} answered ${response.status}`, response.status)
  }
  return text
}

/** requestGateway for an answer in JSON. */
export async function callGateway(
  send: Fetch,
  url: string,
  init: RequestInit & { headers: Record<string, string> },
): Promise<Record<string, unknown>> {
  const text = await requestGateway(send, url, init)
  try {
    return JSON.parse(text) as Record<string, unknown>
  } catch {
    throw new GatewayUnreachable(`${new URL(url).host} answered something unreadable`)
  }
}

/**
 * For check(): reading something that does not exist. "Not found" proves the keys were taken; "not allowed" does not.
 */
export async function readNothing(read: () => Promise<unknown>): Promise<void> {
  try {
    await read()
  } catch (error) {
    if (error instanceof GatewayRefused && (error.status === 404 || error.status === 400)) return
    throw error
  }
}

/** The usual address of one company, for the account's mode. */
export const addressOf = (company: Pick<GatewayCompany, 'addresses'>, account: GatewayAccount) =>
  account.testMode ? company.addresses.test : company.addresses.live
