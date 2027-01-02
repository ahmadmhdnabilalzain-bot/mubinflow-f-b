/**
 * The delivery apps, each behind the same small interface.
 *
 * None of the real connections works yet, and none was ever tried against a real app: every app has to approve this
 * system as a partner before it hands out keys and the documents of its interface. Until then orders are typed in, menus
 * are uploaded by hand and payout statements are read from files. The built-in test app behaves like a connected one and
 * is refused on a live system.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import type { AppMode, DeliveryAppKey } from '@mubinflow/contracts'
import { z } from 'zod'
import type { Config } from '../../../platform/config.ts'

const Option = z.object({
  sku: z.string().max(120),
  name: z.string().max(200),
  qty: z.int().min(1).max(50),
  priceFils: z.int().min(0).max(100_000_000),
})

export const AppMessage = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('order'),
    ref: z.string().min(1).max(120),
    /** The short number on the app's tablet and the rider's phone. */
    code: z.string().min(1).max(40),
    placedAt: z.iso.datetime({ offset: true }),
    lines: z
      .array(
        z.object({
          sku: z.string().max(120),
          name: z.string().max(200),
          qty: z.int().min(1).max(99),
          unitFils: z.int().min(0).max(100_000_000),
          options: z.array(Option).max(40).default([]),
          note: z.string().max(300).nullish(),
        }),
      )
      .min(1)
      .max(60),
    /** What the guest's food cost after the restaurant's own discount. */
    totalFils: z.int().min(0).max(100_000_000),
    discountFils: z.int().min(0).max(100_000_000).default(0),
    note: z.string().max(500).nullish(),
    customerName: z.string().max(120).nullish(),
    phone: z.string().max(40).nullish(),
    address: z.string().max(500).nullish(),
    ownDelivery: z.boolean().default(false),
  }),
  z.object({ type: z.literal('cancel'), ref: z.string().min(1).max(120) }),
  z.object({ type: z.literal('picked_up'), ref: z.string().min(1).max(120) }),
])
export type AppMessage = z.infer<typeof AppMessage>
export type AppOrderMessage = Extract<AppMessage, { type: 'order' }>

export interface Reply {
  kind: 'accept' | 'reject' | 'ready' | 'availability' | 'store' | 'menu'
  ref: string | null
  storeRef: string | null
  content: Record<string, unknown>
}

export type SendResult =
  { ok: true } | { ok: false; error: string /** The app has cancelled the order. */; gone?: boolean }

export interface DeliveryApp {
  /** The messages in a call from the app. Null when the signature is not the app's. Throws when it cannot be read. */
  read(
    headers: Record<string, string | string[] | undefined>,
    body: Buffer,
    secret: string,
    now: Date,
  ): AppMessage[] | null
  send(reply: Reply): Promise<SendResult>
}

const same = (a: string, b: string) => {
  const [x, y] = [Buffer.from(a.toLowerCase()), Buffer.from(b.toLowerCase())]
  return x.length === y.length && timingSafeEqual(x, y)
}
const header = (headers: Record<string, string | string[] | undefined>, name: string) => {
  const value = headers[name]
  return typeof value === 'string' ? value : ''
}
const hmac = (secret: string, text: string) => createHmac('sha256', secret).update(text).digest('hex')

/** How the test app signs what it sends: "timestamp.body", five minutes of leeway. */
export function signTest(secret: string, body: string, at: Date): Record<string, string> {
  const timestamp = String(Math.floor(at.getTime() / 1000))
  return { 'x-mf-timestamp': timestamp, 'x-mf-signature': `sha256=${hmac(secret, `${timestamp}.${body}`)}` }
}

export interface TestApp extends DeliveryApp {
  /** For tests: the app does not answer. */
  down: boolean
  /** For tests: references the app has cancelled, which it says when they are answered. */
  readonly gone: Set<string>
}

export const testApp: TestApp = {
  down: false,
  gone: new Set<string>(),
  read(headers, body, secret, now) {
    const timestamp = header(headers, 'x-mf-timestamp')
    const age = Math.abs(now.getTime() / 1000 - Number(timestamp))
    const expected = `sha256=${hmac(secret, `${timestamp}.${body.toString()}`)}`
    if (!timestamp || !(age <= 300) || !same(header(headers, 'x-mf-signature'), expected)) return null
    return [AppMessage.parse(JSON.parse(body.toString()))]
  },
  async send(reply) {
    if (this.down) return { ok: false, error: 'The app did not answer' }
    if (reply.ref && this.gone.has(reply.ref) && reply.kind === 'accept') {
      return { ok: false, error: 'The order was already cancelled', gone: true }
    }
    return { ok: true }
  },
}

// Deliveroo. Its documentation site could not be opened from where this was written. The signature (HMAC-SHA256 in hex of
// "sequence-guid space body") and the event names come from search summaries of api-docs.deliveroo.com. Every field name
// below is a GUESS. It stays switched off until somebody checked it against the real documents with a sandbox account.
const Money = z.object({ fractional: z.int().min(0) })
const DeliverooEvent = z.object({
  event: z.string(),
  body: z.object({
    order: z.object({
      id: z.string(),
      display_id: z.string(),
      status: z.string(),
      created_at: z.string().optional(),
      items: z
        .array(
          z.object({
            pos_item_id: z.string().default(''),
            name: z.string(),
            quantity: z.int().min(1),
            unit_price: Money,
            modifiers: z
              .array(
                z.object({
                  pos_item_id: z.string().default(''),
                  name: z.string(),
                  quantity: z.int().min(1),
                  unit_price: Money,
                }),
              )
              .default([]),
          }),
        )
        .default([]),
      total_price: Money.optional(),
      notes: z.string().optional(),
    }),
  }),
})

export const deliveroo: DeliveryApp = {
  read(headers, body, secret, now) {
    const guid = header(headers, 'x-deliveroo-sequence-guid')
    const expected = hmac(secret, `${guid} ${body.toString()}`)
    if (!guid || !same(header(headers, 'x-deliveroo-hmac-sha256'), expected)) return null
    const { event, body: content } = DeliverooEvent.parse(JSON.parse(body.toString()))
    const { order } = content
    const status = order.status.toLowerCase()
    if (status === 'canceled' || status === 'cancelled' || status === 'rejected') {
      return [{ type: 'cancel', ref: order.id }]
    }
    if (event !== 'order.new') return []
    const lines = order.items.map((i) => ({
      sku: i.pos_item_id,
      name: i.name,
      qty: i.quantity,
      unitFils: i.unit_price.fractional,
      options: i.modifiers.map((m) => ({
        sku: m.pos_item_id,
        name: m.name,
        qty: m.quantity,
        priceFils: m.unit_price.fractional,
      })),
    }))
    return [
      AppMessage.parse({
        type: 'order',
        ref: order.id,
        code: order.display_id,
        placedAt: order.created_at ?? now.toISOString(),
        lines,
        totalFils:
          order.total_price?.fractional ??
          lines.reduce(
            (s, l) => s + l.qty * (l.unitFils + l.options.reduce((o, x) => o + x.qty * x.priceFils, 0)),
            0,
          ),
        note: order.notes ?? null,
      }),
    ]
  },
  async send() {
    return { ok: false, error: 'Deliveroo is not connected' }
  },
}

/**
 * Why orders of an app cannot arrive by themselves. Talabat, Deliveroo, Careem and Keeta have a partner programme
 * (research, section 4); nothing public was found for noon and Smiles.
 */
export const MISSING: Record<DeliveryAppKey, 'partner_approval' | 'no_public_route'> = {
  talabat: 'partner_approval',
  deliveroo: 'partner_approval',
  careem: 'partner_approval',
  keeta: 'partner_approval',
  noon: 'no_public_route',
  smiles: 'no_public_route',
  other: 'no_public_route',
}

export const testAllowed = (config: Pick<Config, 'env'>) => config.env !== 'production'

/** The connection of an account, or null when there is none: typed in by hand, or not usable on this system. */
export function connectionOf(config: Pick<Config, 'env'>, mode: AppMode): DeliveryApp | null {
  return mode === 'test' && testAllowed(config) ? testApp : null
}
