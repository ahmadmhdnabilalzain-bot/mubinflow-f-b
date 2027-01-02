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

/** Dirhams as a text with up to two decimals, above zero. In fils; NaN when written otherwise. */
const fils = (amount: unknown) =>
  typeof amount === 'string' && /^\d+(\.\d{1,2})?$/.test(amount) && Number(amount) > 0
    ? Math.round(Number(amount) * 100)
    : Number.NaN

interface Checkout {
  lang: string
  merchant_code: string
  merchant_urls?: Record<string, string>
  payment: {
    amount: string
    currency: string
    buyer?: { phone?: string }
    order?: { reference_id?: string; items?: Record<string, unknown>[] }
  }
}

/** Why a session is refused (docs.tabby.ai: session payload, custom payment links). */
function wrong({ lang, merchant_urls, payment }: Checkout): string | null {
  if (Number.isNaN(fils(payment.amount))) return 'amount'
  // assumed: an account of the UAE takes dirhams only.
  if (payment.currency !== 'AED') return 'currency'
  if (lang !== 'en' && lang !== 'ar') return 'lang'
  // The full web checkout also marks the buyer's name, email and address; the payment link page the phone only.
  if (!payment.buyer?.phone) return 'buyer.phone'
  if (!payment.order?.reference_id) return 'order.reference_id'
  const items = payment.order.items ?? []
  const complete = items.every(
    (item) =>
      item.title && item.category && (item.quantity as number) >= 1 && !Number.isNaN(fils(item.unit_price)),
  )
  if (!items.length || !complete) return 'order.items'
  // assumed: the pages to come back to are needed.
  const urls = ['success', 'cancel', 'failure'].every((key) => URL.canParse(merchant_urls?.[key] ?? ''))
  return urls ? null : 'merchant_urls'
}

const no = (error: string): StandinAnswer => ({ status: 400, body: { errorType: 'bad_data', error } })

const standin: Standin = {
  values,
  open() {
    const payments = new Map<string, Payment>()
    const handle = ({ method, url, headers, body }: StandinRequest): StandinAnswer => {
      if (headers.authorization !== `Bearer ${values.secretKey}`) return { status: 401, body: {} }
      if (method === 'POST' && url.pathname === '/api/v2/checkout') {
        const input = JSON.parse(body) as Checkout
        if (input.merchant_code !== values.merchantCode) return { status: 401, body: {} }
        const refused = wrong(input)
        if (refused) return no(refused)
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
      // The reference_id makes a repeated capture or refund harmless: the first result comes back.
      if (verb === 'captures') {
        const input = JSON.parse(body) as { amount: string; reference_id: string }
        if (!payment.captures.some((c) => c.reference_id === input.reference_id)) {
          if (payment.status !== 'AUTHORIZED') return no('status')
          if (!(total(payment.captures) + fils(input.amount) <= fils(payment.amount))) return no('amount')
          payment.captures.push(input)
          // Capturing all of it closes the payment; a part does not.
          if (total(payment.captures) === fils(payment.amount)) payment.status = 'CLOSED'
        }
      }
      if (verb === 'refunds') {
        const input = JSON.parse(body) as { amount: string; reference_id: string }
        if (!payment.refunds.some((r) => r.reference_id === input.reference_id)) {
          // Only a closed payment, and no more than is left of what was captured.
          if (payment.status !== 'CLOSED') return no('status')
          if (!(total(payment.refunds) + fils(input.amount) <= total(payment.captures))) return no('amount')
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
