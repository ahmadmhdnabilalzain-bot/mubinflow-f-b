import { network, type Standin, type StandinAnswer, type StandinRequest } from './kit.ts'

const values = { secretKey: 'sk_test_standin', merchantCode: 'AE' }

interface Payment {
  id: string
  status: string
  amount: string
  captures: { amount: string; reference_id: string }[]
  refunds: { amount: string; reference_id: string }[]
}

const total = (list: { amount: string }[]) =>
  list.reduce((sum, x) => sum + Math.round(Number(x.amount) * 100), 0)

const standin: Standin = {
  values,
  open() {
    const payments = new Map<string, Payment>()
    const handle = ({ method, url, headers, body }: StandinRequest): StandinAnswer => {
      if (headers.authorization !== `Bearer ${values.secretKey}`) return { status: 401, body: {} }
      if (method === 'POST' && url.pathname === '/api/v2/checkout') {
        const input = JSON.parse(body) as { merchant_code: string; payment: { amount: string } }
        if (input.merchant_code !== values.merchantCode) return { status: 401, body: {} }
        const id = `pay-${payments.size + 1}`
        payments.set(id, { id, status: 'CREATED', amount: input.payment.amount, captures: [], refunds: [] })
        return {
          body: {
            id: `session-${payments.size}`,
            status: 'created',
            payment: { id },
            configuration: {
              available_products: { installments: [{ web_url: `https://checkout.tabby.example/${id}` }] },
            },
          },
        }
      }
      if (url.pathname.startsWith('/api/v2/checkout/')) return { body: {} }
      const [, , , , id, verb] = url.pathname.split('/')
      const payment = payments.get(id ?? '')
      if (!payment) return { status: 404, body: {} }
      if (verb === 'captures') {
        const input = JSON.parse(body) as { amount: string; reference_id: string }
        if (!payment.captures.some((c) => c.reference_id === input.reference_id)) payment.captures.push(input)
        payment.status = 'CLOSED'
      }
      if (verb === 'refunds') {
        const input = JSON.parse(body) as { amount: string; reference_id: string }
        if (!payment.refunds.some((r) => r.reference_id === input.reference_id)) {
          if (total(payment.refunds) + total([input]) > total(payment.captures)) {
            return { status: 400, body: {} }
          }
          payment.refunds.push(input)
        }
      }
      return { body: { ...payment, currency: 'AED' } }
    }
    const { send, requests } = network(handle)
    const get = (ref: string) => payments.get(ref.split('~')[0] ?? '') as Payment
    return {
      send,
      requests,
      askedFils: (ref) => Math.round(Number(get(ref).amount) * 100),
      pay: (ref) => {
        get(ref).status = 'AUTHORIZED'
      },
      decline: (ref) => {
        get(ref).status = 'REJECTED'
      },
      callback: () => null,
      refundedFils: (ref) => total(get(ref).refunds),
    }
  },
}
export default standin
