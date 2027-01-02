import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import {
  field,
  json,
  ok,
  type Request,
  type Transport,
} from '../../../../../platform/connectors/connector.ts'
import { AppMessage, type DeliveryApp, type Reply, type SendResult } from '../../apps.ts'
import type { DeliveryCompany } from '../company.ts'

const Item = z.object({
  plu: z.string().default(''),
  name: z.string(),
  quantity: z.int().min(1),
  price: z.int().min(0),
  subItems: z
    .array(
      z.object({
        plu: z.string().default(''),
        name: z.string(),
        quantity: z.int().min(1),
        price: z.int().min(0),
      }),
    )
    .default([]),
})
const Order = z.object({
  _id: z.string(),
  channelOrderId: z.string().optional(),
  channelOrderDisplayId: z.string().optional(),
  _created: z.string().optional(),
  decimalDigits: z.int().min(0).max(3).default(2),
  note: z.string().optional(),
  customer: z.object({ name: z.string().optional(), phoneNumber: z.string().optional() }).optional(),
  items: z.array(Item).min(1),
})
const Status = z.object({ orderId: z.string(), status: z.int() })

/** Their numbers for the state of an order. */
const STATUS = { accept: 20, ready: 70, reject: 110 } as const
const CANCELLED = [100, 110]

const domains = { production: 'api.deliverect.com', staging: 'api.staging.deliverect.com' }

const signatureFits = (secret: string, body: Buffer, given: string | string[] | undefined) => {
  const expected = Buffer.from(createHmac('sha256', secret).update(body).digest('hex'))
  const got = Buffer.from(typeof given === 'string' ? given.toLowerCase() : '')
  return Boolean(secret) && got.length === expected.length && timingSafeEqual(got, expected)
}

function read(body: Buffer, now: Date): AppMessage[] {
  const data = JSON.parse(body.toString()) as Record<string, unknown>
  if (!data.items) {
    const status = Status.safeParse(data)
    // Other news, such as where the rider is, asks nothing of the till.
    return status.success && CANCELLED.includes(status.data.status)
      ? [{ type: 'cancel', ref: status.data.orderId }]
      : []
  }
  const order = Order.parse(data)
  // Their amounts carry their own number of decimals. Ours are fils.
  const fils = (amount: number) => Math.round(amount * 10 ** (2 - order.decimalDigits))
  const lines = order.items.map((i) => ({
    sku: i.plu,
    name: i.name,
    qty: i.quantity,
    unitFils: fils(i.price),
    options: i.subItems.map((s) => ({
      sku: s.plu,
      name: s.name,
      qty: s.quantity,
      priceFils: fils(s.price),
    })),
  }))
  return [
    AppMessage.parse({
      type: 'order',
      ref: order._id,
      code: (order.channelOrderDisplayId ?? order.channelOrderId ?? order._id.slice(-6)).slice(0, 40),
      placedAt: order._created
        ? new Date(`${order._created.replace(/Z$/, '')}Z`).toISOString()
        : now.toISOString(),
      lines,
      totalFils: lines.reduce(
        (sum, l) => sum + l.qty * (l.unitFils + l.options.reduce((o, x) => o + x.qty * x.priceFils, 0)),
        0,
      ),
      note: order.note ?? null,
      customerName: order.customer?.name ?? null,
      phone: order.customer?.phoneNumber ?? null,
    }),
  ]
}

function client(values: Record<string, string>, send: Transport) {
  const domain = values.environment === 'staging' ? domains.staging : domains.production
  let token = ''
  const signIn = async () => {
    if (token) return token
    const answer = await send(`https://${domain}/oauth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client_id: values.clientId,
        client_secret: values.clientSecret,
        audience: `https://${domain}/api/v2/`,
        grant_type: 'client_credentials',
      }),
    })
    const got = json(answer).access_token
    if (!ok(answer) || typeof got !== 'string')
      throw new Error(`Deliverect refused the key (${answer.status})`)
    token = got
    return token
  }
  return async (path: string, body: object) => {
    const request: Request = {
      method: 'POST',
      headers: { authorization: `Bearer ${await signIn()}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }
    const answer = await send(`https://${domain}${path}`, request)
    if (!ok(answer)) throw new Error(`Deliverect answered ${answer.status}`)
  }
}

function connect(values: Record<string, string>, { send, now }: { send: Transport; now: Date }): DeliveryApp {
  const post = client(values, send)
  const location = values.locationId ?? ''
  const snooze = async (plus: string[], until: Date) => {
    if (!plus.length) return
    await post('/products/snoozeByPlus', {
      account: values.accountId,
      location,
      plus,
      snoozeStart: now.toISOString(),
      snoozeEnd: until.toISOString(),
    })
  }
  const tell = async (reply: Reply) => {
    if (reply.kind === 'accept' || reply.kind === 'ready' || reply.kind === 'reject') {
      await post(`/orderStatus/${encodeURIComponent(reply.ref ?? '')}`, {
        orderId: reply.ref,
        status: STATUS[reply.kind],
        timeStamp: now.toISOString(),
        reason: String(reply.content.reason ?? ''),
      })
    } else if (reply.kind === 'store') {
      const { state, busyMinutes } = reply.content as { state: string; busyMinutes: number | null }
      await post(`/updateStoreStatus/${encodeURIComponent(location)}`, {
        isActive: state !== 'closed',
        ...(state === 'busy' && busyMinutes ? { prepTime: Math.min(busyMinutes, 60) } : {}),
      })
    } else if (reply.kind === 'availability') {
      const skus = reply.content.skus as { soldOut: string[]; back: string[] }
      // Sold out until somebody says otherwise; what is back is snoozed until this moment, which ends it.
      await snooze(skus.soldOut, new Date(now.getTime() + 365 * 24 * 3600_000))
      await snooze(skus.back, now)
    }
  }
  return {
    read(headers, body, _secret, at) {
      if (!signatureFits(values.webhookSecret ?? '', body, headers['x-deliverect-signature'])) return null
      return read(body, at)
    },
    async send(reply): Promise<SendResult> {
      try {
        await tell(reply)
        return { ok: true }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : 'Deliverect did not answer' }
      }
    },
  }
}

const company: DeliveryCompany = {
  id: 'deliverect',
  name: { en: 'Deliverect (carries several apps)', ar: 'Deliverect (يشمل عدة تطبيقات)' },
  fields: [
    field('environment', 'System', 'النظام', {
      options: [
        { value: 'production', label: { en: 'Live', ar: 'الفعلي' } },
        { value: 'staging', label: { en: 'Deliverect test system', ar: 'نظام Deliverect التجريبي' } },
      ],
    }),
    field('clientId', 'Client ID', 'معرّف العميل'),
    field('clientSecret', 'Client secret', 'سر العميل', { secret: true }),
    field('accountId', 'Account ID', 'معرّف الحساب'),
    field('locationId', 'Location ID', 'معرّف الموقع'),
    field('webhookSecret', 'Webhook secret', 'سر الإشعارات', { secret: true }),
  ],
  abilities: ['receive', 'accept', 'reject', 'ready', 'availability', 'open_close'],
  confirmed: false,
  note: {
    en: 'Give Deliverect support the address shown below for this connection. The menu is kept in Deliverect, with the same item numbers (PLU) matched here.',
    ar: 'أعطوا دعم Deliverect العنوان الظاهر أدناه لهذا الربط. تُحفظ القائمة في Deliverect، وتُطابَق أرقام الأصناف (PLU) هنا.',
  },
  sources: [
    'github.com/Deliverect/n8n-nodes-deliverect 0.1.7 (d80d37c), read 2027-01-02: sign-in, snooze, store status, x-deliverect-signature, new order has _id and items',
    'Only as search summaries of developers.deliverect.com, not confirmed: order status numbers and path, order field names, ending a snooze',
    'Their HMAC guide names another header (X-Server-Authorization-HMAC-SHA256): check with the first real order',
  ],
  connect,
}
export default company
