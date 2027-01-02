import { noonFils } from '../infrastructure/gateways/noon.ts'
import { jsonCallback, network, type Standin, type StandinAnswer, type StandinRequest } from './kit.ts'

const values = {
  businessId: 'standin_business',
  applicationId: 'standin_app',
  applicationKey: 'application_key_standin',
}
const credential = Buffer.from(
  `${values.businessId}.${values.applicationId}:${values.applicationKey}`,
).toString('base64')

interface Order {
  id: number
  reference: string
  fils: number
  status: 'INITIATED' | 'CAPTURED' | 'FAILED' | 'CANCELLED' | 'PARTIALLY_REFUNDED' | 'REFUNDED'
  refunded: number
  refunds: { id: string; type: 'REFUND'; status: 'SUCCESS'; transactionReference: string }[]
}

interface Request {
  apiOperation?: string
  order?: {
    id?: string
    reference?: string
    amount?: string
    currency?: string
    name?: string
    channel?: string
    category?: string
  }
  configuration?: { returnUrl?: string }
  transaction?: { amount?: string; currency?: string; transactionReference?: string }
}

const standin: Standin = {
  values,
  open() {
    const orders = new Map<string, Order>()
    const no = (status: number, resultCode: number): StandinAnswer => ({
      status,
      body: { resultCode, message: 'Refused' },
    })
    const yes = (result: unknown): StandinAnswer => ({
      body: { resultCode: 0, message: 'Processed successfully', result },
    })
    const shown = (o: Order) => ({
      id: o.id,
      reference: o.reference,
      status: o.status,
      amount: o.fils / 100,
      currency: 'AED',
      totalCapturedAmount: ['INITIATED', 'FAILED', 'CANCELLED'].includes(o.status) ? 0 : o.fils / 100,
      totalRefundedAmount: o.refunded / 100,
    })
    const transactions = (o: Order) =>
      ['INITIATED', 'FAILED', 'CANCELLED'].includes(o.status)
        ? []
        : [{ id: `sale-${o.id}`, type: 'SALE', status: 'SUCCESS' }, ...o.refunds]

    const handle = ({ method, url, headers, body }: StandinRequest): StandinAnswer => {
      if (headers.authorization !== `Key_Test ${credential}`) return no(401, 1500)
      const path = url.pathname.replace('/payment/v1', '')
      if (method === 'GET') {
        const order = orders.get(path.slice('/order/'.length))
        const paymentDetails = order?.status === 'CAPTURED' ? { brand: 'VISA', cardCountry: 'AE' } : undefined
        return order
          ? yes({ order: shown(order), transactions: transactions(order), paymentDetails })
          : no(404, 19001)
      }
      const request = JSON.parse(body) as Request
      if (path !== '/order') return no(404, 1)
      if (request.apiOperation === 'INITIATE') {
        // assumed: more than two decimals of a dirham are refused, and so is every currency but AED.
        const fils = noonFils(request.order?.amount)
        if (!fils || request.order?.currency !== 'AED') return no(400, 5001)
        // Mandatory on the hosted page, name at most 50, and no query string on returnUrl (noon's documents).
        // assumed: the result codes (19004 is noon's "invalid field").
        const { name, channel, category } = request.order
        const back = request.configuration?.returnUrl ?? ''
        if (!name || name.length > 50 || !category) return no(400, 19004)
        if (!['web', 'mobile'].includes((channel ?? '').toLowerCase())) return no(400, 19004)
        if (!back.startsWith('https://') || back.includes('?')) return no(400, 19004)
        const order: Order = {
          id: 600000001 + orders.size,
          reference: request.order.reference ?? '',
          fils,
          status: 'INITIATED',
          refunded: 0,
          refunds: [],
        }
        orders.set(String(order.id), order)
        return yes({
          order: shown(order),
          checkoutData: { postUrl: `https://pay-test.noonpayments.com/default/index.html?info=${order.id}` },
        })
      }
      const order = orders.get(String(request.order?.id))
      if (!order) return no(404, 19001)
      if (request.apiOperation === 'CANCEL') {
        if (order.status !== 'INITIATED') return no(400, 19004)
        order.status = 'CANCELLED'
        return yes({ order: shown(order) })
      }
      if (request.apiOperation === 'REFUND') {
        const amount = noonFils(request.transaction?.amount)
        const reference = request.transaction?.transactionReference ?? ''
        if (order.refunds.some((r) => r.transactionReference === reference)) return no(200, 19069)
        // Never more than was captured (noon's refund reference).
        if (!amount || order.refunded + amount > order.fils || order.status === 'INITIATED') {
          return no(200, 19017)
        }
        order.refunded += amount
        order.status = order.refunded === order.fils ? 'REFUNDED' : 'PARTIALLY_REFUNDED'
        const made = {
          id: `refund-${order.refunds.length + 1}`,
          type: 'REFUND' as const,
          status: 'SUCCESS' as const,
          transactionReference: reference,
        }
        order.refunds.push(made)
        return yes({ order: shown(order), transaction: made })
      }
      return no(400, 5000)
    }
    const { send, requests } = network(handle)
    const get = (ref: string) => orders.get(ref) as Order
    return {
      send,
      requests,
      askedFils: (ref) => orders.get(ref)?.fils ?? null,
      pay: (ref) => {
        get(ref).status = 'CAPTURED'
      },
      decline: (ref) => {
        get(ref).status = 'FAILED'
      },
      // Unsigned here: the driver only takes the order number from it and asks.
      callback: (ref) =>
        jsonCallback({ orderId: Number(ref), orderStatus: get(ref)?.status, eventId: `event-${ref}` }),
      refundedFils: (ref) => orders.get(ref)?.refunded ?? 0,
    }
  },
}
export default standin
