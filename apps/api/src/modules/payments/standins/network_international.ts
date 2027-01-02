import { network, type Standin, type StandinAnswer, type StandinRequest } from './kit.ts'

const values = { secretKey: 'bmktc3RhbmRpbjprZXk=', outletRef: 'outlet-standin' }
const HOST = 'https://api-gateway.sandbox.ngenius-payments.com'
const TOKEN = 'standin-access-token'

interface Order {
  reference: string
  amount: number
  state: string
  refunds: number[]
}

const standin: Standin = {
  values,
  open() {
    const orders = new Map<string, Order>()
    const base = `/transactions/outlets/${values.outletRef}/orders`
    const given = (o: Order) => o.refunds.reduce((a, b) => a + b, 0)
    const shown = (o: Order) => {
      const money = { currencyCode: 'AED', value: o.amount }
      const self = `${HOST}${base}/${o.reference}/payments/p1/captures/c1`
      const taken = ['CAPTURED', 'PARTIALLY_REFUNDED'].includes(o.state)
      return {
        reference: o.reference,
        amount: money,
        _links: { payment: { href: `https://paypage.sandbox.ngenius-payments.com/?code=${o.reference}` } },
        _embedded: {
          payment: [
            {
              state: o.state,
              amount: money,
              ...(taken ? { paymentMethod: { name: 'VISA' } } : {}),
              _embedded: taken
                ? {
                    'cnp:capture': [
                      {
                        state: 'SUCCESS',
                        amount: money,
                        _links: { self: { href: self }, 'cnp:refund': { href: `${self}/refund` } },
                      },
                    ],
                  }
                : {},
            },
          ],
        },
      }
    }
    const handle = ({ method, url, headers, body }: StandinRequest): StandinAnswer => {
      if (url.pathname === '/identity/auth/access-token') {
        return headers.authorization === `Basic ${values.secretKey}`
          ? { body: { access_token: TOKEN, expires_in: 300 } }
          : { status: 401, body: { errors: [{ message: 'Bad credentials' }] } }
      }
      if (headers.authorization !== `Bearer ${TOKEN}`) return { status: 401, body: {} }
      if (method === 'POST' && url.pathname === base) {
        const input = JSON.parse(body) as { action: string; amount: { value: number; currencyCode: string } }
        if (input.action !== 'SALE' || !Number.isInteger(input.amount.value)) return { status: 422, body: {} }
        const order = {
          reference: `ord-${orders.size + 1}`,
          amount: input.amount.value,
          state: 'STARTED',
          refunds: [],
        }
        orders.set(order.reference, order)
        return { status: 201, body: shown(order) }
      }
      if (!url.pathname.startsWith(`${base}/`)) return { status: 403, body: {} }
      const rest = url.pathname.slice(base.length + 1)
      const order = orders.get(rest.split('/')[0] ?? '')
      if (!order) return { status: 404, body: {} }
      if (method === 'GET') return { body: shown(order) }
      if (method === 'POST' && rest.endsWith('/refund')) {
        const { amount } = JSON.parse(body) as { amount: { value: number } }
        if (given(order) + amount.value > order.amount) {
          return { status: 409, body: { errors: [{ message: 'notRefundable' }] } }
        }
        order.refunds.push(amount.value)
        if (given(order) < order.amount) order.state = 'PARTIALLY_REFUNDED'
        return {
          status: 201,
          body: {
            state: order.state,
            _embedded: {
              'cnp:refund': order.refunds.map((value, i) => ({
                state: 'SUCCESS',
                amount: { currencyCode: 'AED', value },
                _links: { self: { href: `${HOST}/refunds/r${i + 1}` } },
              })),
            },
          },
        }
      }
      return { status: 404, body: {} }
    }
    const { send, requests } = network(handle)
    const get = (ref: string) => orders.get(ref) as Order
    return {
      send,
      requests,
      askedFils: (ref) => orders.get(ref)?.amount ?? null,
      pay: (ref) => {
        get(ref).state = 'CAPTURED'
      },
      decline: (ref) => {
        get(ref).state = 'FAILED'
      },
      // The driver reads no webhook of this company.
      callback: () => null,
      refundedFils: (ref) => given(get(ref)),
    }
  },
}
export default standin
