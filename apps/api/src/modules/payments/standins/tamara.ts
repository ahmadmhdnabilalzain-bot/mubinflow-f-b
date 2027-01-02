import { network, type Standin, type StandinAnswer, type StandinRequest } from './kit.ts'

const values = { secretKey: 'tamara-standin-token' }

interface Order {
  order_id: string
  status: string
  total_amount: { amount: number; currency: string }
  refunds: number[]
}

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)

const standin: Standin = {
  values,
  open() {
    const orders = new Map<string, Order>()
    const handle = ({ method, url, headers, body }: StandinRequest): StandinAnswer => {
      if (headers.authorization !== `Bearer ${values.secretKey}`) return { status: 401, body: {} }
      if (method === 'POST' && url.pathname === '/checkout/in-store-session') {
        const input = JSON.parse(body) as { phone_number: string; total_amount: Order['total_amount'] }
        if (!input.phone_number) return { status: 400, body: {} }
        const id = `order-${orders.size + 1}`
        orders.set(id, { order_id: id, status: 'new', total_amount: input.total_amount, refunds: [] })
        return {
          body: {
            order_id: id,
            checkout_id: `checkout-${orders.size}`,
            checkout_deeplink: `https://checkout.tamara.example/${id}`,
          },
        }
      }
      if (url.pathname.endsWith('/void')) return { body: {} }
      if (url.pathname === '/payments/capture') {
        const order = orders.get((JSON.parse(body) as { order_id: string }).order_id)
        if (order?.status !== 'authorised') return { status: 409, body: {} }
        order.status = 'fully_captured'
        return { body: { capture_id: 'capture-1' } }
      }
      const parts = url.pathname.split('/')
      const order = orders.get(parts.find((p) => p.startsWith('order-')) ?? '')
      if (!order) return { status: 404, body: {} }
      if (url.pathname.startsWith('/payments/simplified-refund/')) {
        const { total_amount } = JSON.parse(body) as { total_amount: Order['total_amount'] }
        const fils = Math.round(total_amount.amount * 100)
        if (sum(order.refunds) + fils > Math.round(order.total_amount.amount * 100)) {
          return { status: 400, body: {} }
        }
        order.refunds.push(fils)
        return { body: { refund_id: `refund-${order.refunds.length}` } }
      }
      if (url.pathname.endsWith('/authorise')) order.status = 'authorised'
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
