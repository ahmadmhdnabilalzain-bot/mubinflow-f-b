import { network, type Standin, type StandinAnswer, type StandinRequest } from './kit.ts'

const values = { secretKey: 'bmktc3RhbmRpbjprZXk=', outletRef: 'outlet-standin' }
const HOST = 'https://api-gateway.sandbox.ngenius-payments.com'
const TOKEN = 'standin-access-token'
const PAYMENT_TYPE = 'application/vnd.ni-payment.v2+json'

interface Money {
  value?: unknown
  currencyCode?: string
}

/** Whole fils: Network's plugins send minor units. assumed: nothing but AED, and more than nothing. */
const isMoney = (money: Money | undefined): money is { value: number; currencyCode: 'AED' } =>
  money?.currencyCode === 'AED' && Number.isInteger(money.value) && (money.value as number) > 0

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
        // The media types of Network's library. assumed: another one is answered 415.
        if (headers['content-type'] !== 'application/vnd.ni-identity.v1+json') {
          return { status: 415, body: {} }
        }
        return headers.authorization === `Basic ${values.secretKey}`
          ? { body: { access_token: TOKEN, expires_in: 300 } }
          : { status: 401, body: { errors: [{ message: 'Bad credentials' }] } }
      }
      if (headers.authorization !== `Bearer ${TOKEN}`) return { status: 401, body: {} }
      if (
        method === 'POST' &&
        (headers['content-type'] !== PAYMENT_TYPE || headers.accept !== PAYMENT_TYPE)
      ) {
        return { status: 415, body: {} }
      }
      if (method === 'POST' && url.pathname === base) {
        const input = JSON.parse(body) as {
          action: string
          amount?: Money
          merchantOrderReference?: string
        }
        // merchantOrderReference is optional, of letters, digits and hyphens.
        const reference = input.merchantOrderReference
        if (input.action !== 'SALE' || !isMoney(input.amount)) return { status: 422, body: {} }
        if (reference !== undefined && !/^[A-Za-z0-9-]+$/.test(reference)) return { status: 422, body: {} }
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
        const { amount } = JSON.parse(body) as { amount?: Money }
        if (!isMoney(amount)) return { status: 422, body: {} }
        // assumed: the status and message of a refund that is more than what is left.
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
