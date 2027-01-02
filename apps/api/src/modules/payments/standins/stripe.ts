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

/** The languages of the payment page, from the types of the stripe npm package 23.4.0. */
const LOCALES = (
  'ar auto bg cs da de el en en-GB es es-419 et fi fil fr fr-CA he hi-IN hr hu id it ja ko lt lv ms mt nb nl pl ' +
  'pt pt-BR ro ru sk sl sv th tr vi zh zh-HK zh-TW'
).split(' ')

const whole = (text: string | null) => (text !== null && /^\d+$/.test(text) ? Number(text) : Number.NaN)

/** Why a new session is refused, and what it comes to. */
function read(form: URLSearchParams): { amount: number } | { refused: string } {
  if (form.get('mode') !== 'payment') return { refused: 'mode' }
  if (!URL.canParse(form.get('success_url') ?? '')) return { refused: 'success_url' }
  if ((form.get('client_reference_id') ?? '').length > 200) return { refused: 'client_reference_id' }
  if (form.has('locale') && !LOCALES.includes(form.get('locale') ?? '')) return { refused: 'locale' }
  // Stripe takes 30 minutes to 24 hours from now. The stand-in has no clock: only the form of it is checked.
  if (form.has('expires_at') && !(whole(form.get('expires_at')) < 1e11)) return { refused: 'expires_at' }
  let amount = 0
  for (let i = 0; i === 0 || form.has(`line_items[${i}][quantity]`); i += 1) {
    const line = `line_items[${i}]`
    const quantity = whole(form.get(`${line}[quantity]`))
    const unit = whole(form.get(`${line}[price_data][unit_amount]`))
    if (!(quantity > 0) || !Number.isInteger(unit)) return { refused: 'amount' }
    // assumed: Stripe takes many currencies; this venue's money is dirhams only.
    if (form.get(`${line}[price_data][currency]`) !== 'aed') return { refused: 'currency' }
    if (!form.get(`${line}[price_data][product_data][name]`)) return { refused: 'name' }
    amount += quantity * unit
  }
  // At least AED 2.00 and at most eight digits (docs.stripe.com/currencies).
  if (amount < 200 || amount > 99_999_999) return { refused: 'amount' }
  return { amount }
}

const no = (code: string): StandinAnswer => ({ status: 400, body: { error: { code } } })

const standin: Standin = {
  values,
  open() {
    const sessions = new Map<string, Session>()
    const once = new Map<string, { asked: string; answer: StandinAnswer }>()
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
      if (method === 'POST' && body && headers['content-type'] !== 'application/x-www-form-urlencoded') {
        return no('content_type')
      }
      const key = method === 'POST' ? headers['idempotency-key'] : undefined
      if (key && key.length > 255) return no('idempotency_key_too_long')
      // The same key gets the first answer again, and is refused for another request.
      const asked = `${url.pathname} ${body}`
      const before = key ? once.get(key) : undefined
      if (before) return before.asked === asked ? before.answer : no('idempotency_error')
      const answer = respond(method, url.pathname.replace('/v1', ''), new URLSearchParams(body))
      if (key) once.set(key, { asked, answer })
      return answer
    }
    const respond = (method: string, path: string, form: URLSearchParams): StandinAnswer => {
      if (path === '/balance') return { body: { object: 'balance' } }
      if (method === 'POST' && path === '/checkout/sessions') {
        const asked = read(form)
        if ('refused' in asked) return no(asked.refused)
        const session = {
          reference: String(form.get('client_reference_id') ?? ''),
          id: `cs_${sessions.size + 1}`,
          amount: asked.amount,
          status: 'open' as const,
          paid: false,
          refunded: 0,
        }
        sessions.set(session.id, session)
        return { body: shown(session) }
      }
      if (method === 'POST' && path === '/refunds') {
        const session = sessions.get(String(form.get('payment_intent')).slice(3))
        const amount = whole(form.get('amount'))
        if (!session?.paid) return no('payment_intent')
        if (!(amount > 0) || session.refunded + amount > session.amount) return no('amount')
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
        // A session that ran out is told of under its own name.
        const over = get(ref).status === 'expired'
        const body = JSON.stringify({
          id: over ? `evt_${ref}_expired` : `evt_${ref}`,
          type: over ? 'checkout.session.expired' : 'checkout.session.completed',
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
