import { hmacHex } from '../infrastructure/signature.ts'
import { jsonCallback, network, type Standin, type StandinAnswer, type StandinRequest } from './kit.ts'

const values = { secretKey: 'sk_test_standin', webhookSecret: 'whsec_standin' }

interface Session {
  reference: string
  id: string
  amount: number
  status: 'open' | 'complete' | 'expired'
  paid: boolean
  refunded: number
}

const standin: Standin = {
  values,
  open() {
    const sessions = new Map<string, Session>()
    const once = new Map<string, StandinAnswer>()
    const shown = (s: Session) => ({
      id: s.id,
      url: `https://checkout.stripe.com/${s.id}`,
      status: s.status,
      payment_status: s.paid ? 'paid' : 'unpaid',
      payment_intent: s.paid ? `pi_${s.id}` : null,
      amount_total: s.amount,
      currency: 'aed',
      client_reference_id: s.reference,
    })
    const handle = ({ method, url, headers, body }: StandinRequest): StandinAnswer => {
      if (headers.authorization !== `Bearer ${values.secretKey}`) return { status: 401, body: {} }
      const key = headers['idempotency-key']
      if (method === 'POST' && key && once.has(key)) return once.get(key) as StandinAnswer
      const answer = respond(method, url.pathname.replace('/v1', ''), new URLSearchParams(body))
      if (key) once.set(key, answer)
      return answer
    }
    const respond = (method: string, path: string, form: URLSearchParams): StandinAnswer => {
      if (path === '/balance') return { body: { object: 'balance' } }
      if (method === 'POST' && path === '/checkout/sessions') {
        const amount = [0, 1].reduce(
          (sum, i) => sum + Number(form.get(`line_items[${i}][price_data][unit_amount]`) ?? 0),
          0,
        )
        const session = {
          reference: String(form.get('client_reference_id') ?? ''),
          id: `cs_${sessions.size + 1}`,
          amount,
          status: 'open' as const,
          paid: false,
          refunded: 0,
        }
        sessions.set(session.id, session)
        return { body: shown(session) }
      }
      if (method === 'POST' && path === '/refunds') {
        const session = sessions.get(String(form.get('payment_intent')).slice(3))
        const amount = Number(form.get('amount'))
        if (!session || session.refunded + amount > session.amount) return { status: 400, body: {} }
        session.refunded += amount
        return { body: { id: `re_${session.refunded}`, status: 'succeeded' } }
      }
      if (path.startsWith('/payment_intents/')) {
        const charge = { payment_method_details: { card: { brand: 'visa', country: 'AE' } } }
        return { body: { latest_charge: charge } }
      }
      const [, , , id, action] = path.split('/')
      const session = sessions.get(decodeURIComponent(path.split('/')[3] ?? id ?? ''))
      if (!session) return { status: 404, body: {} }
      if (action === 'expire' || path.endsWith('/expire')) {
        if (session.status !== 'open') return { status: 400, body: {} }
        session.status = 'expired'
      }
      return { body: shown(session) }
    }
    const { send, requests } = network(handle)
    const get = (ref: string) => sessions.get(ref) as Session
    return {
      send,
      requests,
      askedFils: (ref) => sessions.get(ref)?.amount ?? null,
      pay: (ref) => Object.assign(get(ref), { status: 'complete', paid: true }),
      decline: (ref) => Object.assign(get(ref), { status: 'expired' }),
      callback(ref) {
        const body = JSON.stringify({
          id: `evt_${ref}`,
          type: 'checkout.session.completed',
          data: { object: shown(get(ref)) },
        })
        const t = Math.floor(Date.parse('2027-01-01T09:00:00Z') / 1000)
        return jsonCallback(body, {
          'stripe-signature': `t=${t},v1=${hmacHex(values.webhookSecret, `${t}.${body}`)}`,
        })
      },
      refundedFils: (ref) => sessions.get(ref)?.refunded ?? 0,
    }
  },
}
export default standin
