import { network, type Standin, type StandinAnswer, type StandinRequest } from './kit.ts'

const values = { secretKey: 'tamara-standin-token' }

interface Order {
  order_id: string
  status: string
  total_amount: { amount: number; currency: string }
  captured: number
  refunds: number[]
}

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)

/** Dirhams as a number with up to two decimals, above zero. In fils; NaN when written otherwise. */
function fils(money: unknown): number {
  const { amount, currency } = (money ?? {}) as { amount?: unknown; currency?: unknown }
  // assumed: an order in the UAE is in dirhams (Tamara says so of its pre-qualification).
  if (currency !== 'AED' || typeof amount !== 'number' || !(amount > 0)) return Number.NaN
  return /^\d+(\.\d{1,2})?$/.test(String(amount)) ? Math.round(amount * 100) : Number.NaN
}

interface NewSession {
  phone_number?: string
  order_reference_id?: string
  locale?: string
  total_amount: Order['total_amount']
  items?: Record<string, unknown>[]
}

const text = (value: unknown, most: number) =>
  typeof value === 'string' && value.length > 0 && value.length <= most

/** Why an in-store session is refused (docs.tamara.co/reference/createinstorecheckoutsession). */
function wrong(input: NewSession): string | null {
  if (!input.phone_number) return 'phone_number'
  if (!input.order_reference_id) return 'order_reference_id'
  if (Number.isNaN(fils(input.total_amount))) return 'total_amount'
  if (input.locale !== undefined && !['ar_SA', 'en_US'].includes(input.locale)) return 'locale'
  const items = input.items ?? []
  const complete = items.every(
    (item) =>
      item.reference_id &&
      item.type &&
      text(item.name, 255) &&
      text(item.sku, 128) &&
      (item.quantity as number) >= 1,
  )
  // The total is the items', as no tax, shipping or discount is sent beside them.
  const sum = items.reduce((so, item) => so + fils(item.total_amount), 0)
  return items.length && complete && sum === fils(input.total_amount) ? null : 'items'
}

const no = (message: string, status = 400): StandinAnswer => ({ status, body: { message } })

const standin: Standin = {
  values,
  open() {
    const orders = new Map<string, Order>()
    const handle = ({ method, url, headers, body }: StandinRequest): StandinAnswer => {
      if (headers.authorization !== `Bearer ${values.secretKey}`) return { status: 401, body: {} }
      if (method === 'POST' && url.pathname === '/checkout/in-store-session') {
        const input = JSON.parse(body) as NewSession
        const refused = wrong(input)
        if (refused) return no(refused)
        const id = `order-${orders.size + 1}`
        orders.set(id, {
          order_id: id,
          status: 'new',
          total_amount: input.total_amount,
          captured: 0,
          refunds: [],
        })
        return {
          body: {
            order_id: id,
            checkout_id: `checkout-${orders.size}`,
            checkout_deeplink: `https://checkout.tamara.example/${id}`,
          },
        }
      }
      if (url.pathname.endsWith('/void')) {
        // A checkout the guest did not finish. assumed: one that was agreed to cannot be voided.
        const order = orders.get(`order-${url.pathname.split('/')[2]?.split('-')[1]}`)
        if (order?.status !== 'new') return no('status', 409)
        order.status = 'expired'
        return { body: {} }
      }
      if (url.pathname === '/payments/capture') {
        const input = JSON.parse(body) as {
          order_id: string
          total_amount: unknown
          shipping_info?: { shipped_at?: string; shipping_company?: string }
        }
        const order = orders.get(input.order_id)
        if (!order) return { status: 404, body: {} }
        if (order.status !== 'authorised') return no('status', 409)
        if (!input.shipping_info?.shipped_at || !input.shipping_info.shipping_company) {
          return no('shipping_info')
        }
        // The stand-in takes one capture per order: all of it, or the rest is not captured.
        if (!(fils(input.total_amount) <= fils(order.total_amount))) return no('total_amount')
        order.captured = fils(input.total_amount)
        order.status = 'fully_captured'
        return { body: { capture_id: 'capture-1' } }
      }
      const parts = url.pathname.split('/')
      const order = orders.get(parts.find((p) => p.startsWith('order-')) ?? '')
      if (!order) return { status: 404, body: {} }
      if (url.pathname.startsWith('/payments/simplified-refund/')) {
        const input = JSON.parse(body) as { total_amount: unknown; comment?: string }
        // Only captured money, with a comment, and no more than is left of it.
        if (!['fully_captured', 'partially_refunded'].includes(order.status)) return no('status', 409)
        if (!input.comment) return no('comment')
        const back = fils(input.total_amount)
        if (!(sum(order.refunds) + back <= order.captured)) return no('invalid_refund_amount')
        order.refunds.push(back)
        order.status = sum(order.refunds) === order.captured ? 'fully_refunded' : 'partially_refunded'
        return { body: { refund_id: `refund-${order.refunds.length}` } }
      }
      if (url.pathname.endsWith('/authorise')) {
        if (order.status !== 'approved') return no('status', 409)
        order.status = 'authorised'
      }
      return { body: order }
    }
    const { send, requests } = network(handle)
    const get = (ref: string) => orders.get(ref.split('~')[0] ?? '') as Order
    return {
      send,
      requests,
      askedFils: (ref) => Math.round(get(ref).total_amount.amount * 100),
      pay: (ref) => {
        get(ref).status = 'approved'
      },
      decline: (ref) => {
        get(ref).status = 'declined'
      },
      callback: () => null,
      refundedFils: (ref) => sum(get(ref).refunds),
    }
  },
}
export default standin
