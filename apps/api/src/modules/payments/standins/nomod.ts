import { formatAed, parseAed } from '@mubinflow/core'
import { network, type Standin, type StandinAnswer, type StandinRequest } from './kit.ts'

const values = { secretKey: 'sk_test_nomod_standin' }

interface Checkout {
  id: string
  reference: string
  fils: number
  status: 'created' | 'paid' | 'cancelled' | 'expired'
  refunded: number
}

const standin: Standin = {
  values,
  open() {
    const checkouts = new Map<string, Checkout>()
    const shown = (c: Checkout) => ({
      id: c.id,
      url: `https://checkout.nomod.com/${c.id}`,
      reference_id: c.reference,
      status: c.status,
      amount: formatAed(c.fils),
      currency: 'AED',
      charges: c.status === 'paid' ? [{ id: `ch_${c.id}`, status: 'paid' }] : [],
    })
    const handle = ({ method, url, headers, body }: StandinRequest): StandinAnswer => {
      if (headers['x-api-key'] !== values.secretKey) return { status: 401, body: {} }
      const path = url.pathname.replace('/v1', '')
      const sent = body ? (JSON.parse(body) as Record<string, unknown>) : {}
      if (method === 'GET' && path === '/charges') return { body: { results: [], count: 0 } }
      if (method === 'POST' && path === '/checkout') {
        const items = sent.items as { unit_amount: string; quantity: number }[]
        const fils = parseAed(String(sent.amount))
        const sum = items.reduce((total, i) => total + parseAed(i.unit_amount) * i.quantity, 0)
        if (sum !== fils) return { status: 400, body: {} }
        const checkout: Checkout = {
          id: `co_${checkouts.size + 1}`,
          reference: String(sent.reference_id),
          fils,
          status: 'created',
          refunded: 0,
        }
        checkouts.set(checkout.id, checkout)
        return { body: shown(checkout) }
      }
      const [, kind, id = '', action] = path.split('/')
      if (kind === 'checkout') {
        const checkout = checkouts.get(id)
        return checkout ? { body: shown(checkout) } : { status: 404, body: {} }
      }
      const checkout = checkouts.get(id.replace('ch_', ''))
      if (kind === 'charges' && method === 'GET' && checkout?.status === 'paid') {
        return { body: { id, status: 'paid', source: { scheme: 'visa', issuer_country: 'AE' } } }
      }
      if (action !== 'refund' || checkout?.status !== 'paid') return { status: 404, body: {} }
      const amount = parseAed(String(sent.amount))
      if (checkout.refunded + amount > checkout.fils) return { status: 400, body: {} }
      checkout.refunded += amount
      return { body: { message: 'Refund initiated' } }
    }
    const { send, requests } = network(handle)
    const get = (ref: string) => checkouts.get(ref) as Checkout
    return {
      send,
      requests,
      askedFils: (ref) => checkouts.get(ref)?.fils ?? null,
      pay: (ref) => {
        get(ref).status = 'paid'
      },
      decline: (ref) => {
        get(ref).status = 'cancelled'
      },
      callback: () => null,
      refundedFils: (ref) => checkouts.get(ref)?.refunded ?? 0,
    }
  },
}
export default standin
