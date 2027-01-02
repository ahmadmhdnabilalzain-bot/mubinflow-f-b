import { hmacHex } from '../infrastructure/signature.ts'
import { jsonCallback, network, type Standin, type StandinAnswer, type StandinRequest } from './kit.ts'

const values = { secretKey: 'ziina-token-standin', webhookSecret: 'ziina-hook-standin' }

interface Intent {
  id: string
  amount: number
  status: 'requires_payment_instrument' | 'completed' | 'failed'
  refunds: Map<string, number>
}

/** Fils, written as a whole number. */
const fils = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0

/** Why a new payment intent is refused (docs.ziina.com/api-reference/payment-intent/create). */
function wrong(input: Record<string, unknown>): string | null {
  // At least AED 2.00, in fils.
  if (!fils(input.amount) || input.amount < 200) return 'amount'
  // assumed: Ziina takes other currencies too; this venue's money is dirhams only.
  if (input.currency_code !== 'AED') return 'currency_code'
  for (const key of ['success_url', 'cancel_url', 'failure_url']) {
    if (key in input && !URL.canParse(String(input[key]))) return key
  }
  // Milliseconds, as a text. It must be in the future, which is not checked: the stand-in has no clock.
  if ('expiry' in input && !(typeof input.expiry === 'string' && /^\d{13}$/.test(input.expiry)))
    return 'expiry'
  if ('test' in input && typeof input.test !== 'boolean') return 'test'
  return null
}

const no = (message: string): StandinAnswer => ({ status: 400, body: { message } })

const standin: Standin = {
  values,
  open() {
    const intents = new Map<string, Intent>()
    const shown = (i: Intent) => ({
      id: i.id,
      status: i.status,
      amount: i.amount,
      currency_code: 'AED',
      redirect_url: `https://pay.ziina.com/${i.id}`,
    })
    const given = (i: Intent) => [...i.refunds.values()].reduce((a, b) => a + b, 0)
    const handle = ({ method, url, headers, body }: StandinRequest): StandinAnswer => {
      if (headers.authorization !== `Bearer ${values.secretKey}`) return { status: 401, body: {} }
      if (method === 'POST' && headers['content-type'] !== 'application/json') return no('content_type')
      const path = url.pathname.replace('/api', '')
      if (method === 'POST' && path === '/payment_intent') {
        const input = JSON.parse(body) as Record<string, unknown>
        const refused = wrong(input)
        if (refused) return no(refused)
        const amount = input.amount as number
        const intent: Intent = {
          id: `pi_${intents.size + 1}`,
          amount,
          status: 'requires_payment_instrument',
          refunds: new Map(),
        }
        intents.set(intent.id, intent)
        return { body: shown(intent) }
      }
      if (method === 'POST' && path === '/refund') {
        const input = JSON.parse(body) as Record<string, unknown> & { id: string; payment_intent_id: string }
        const intent = intents.get(input.payment_intent_id)
        if (!intent) return { status: 404, body: {} }
        // Ziina documents a UUID here. Any text is taken, as the shared test sends short names.
        if (!input.id) return no('id')
        if (!fils(input.amount)) return no('amount')
        // assumed: as for a payment.
        if (input.currency_code !== 'AED') return no('currency_code')
        // assumed: the same id pays nothing twice, and only a completed payment gives back, up to what it took.
        if (!intent.refunds.has(input.id)) {
          if (intent.status !== 'completed') return no('status')
          if (given(intent) + input.amount > intent.amount) return no('amount')
          intent.refunds.set(input.id, input.amount)
        }
        // A new refund is answered as not finished yet, as in the documented example.
        return { body: { id: input.id, status: 'pending' } }
      }
      const intent = intents.get(path.split('/')[2] ?? '')
      return intent ? { body: shown(intent) } : { status: 404, body: {} }
    }
    const { send, requests } = network(handle)
    const get = (ref: string) => intents.get(ref) as Intent
    return {
      send,
      requests,
      askedFils: (ref) => intents.get(ref)?.amount ?? null,
      pay: (ref) => {
        get(ref).status = 'completed'
      },
      decline: (ref) => {
        get(ref).status = 'failed'
      },
      callback(ref) {
        const body = JSON.stringify({ event: 'payment_intent.status.updated', data: shown(get(ref)) })
        return jsonCallback(body, { 'x-hmac-signature': hmacHex(values.webhookSecret, body) })
      },
      refundedFils: (ref) => given(get(ref)),
    }
  },
}
export default standin
