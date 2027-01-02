import { hmacHex } from '../infrastructure/signature.ts'
import { jsonCallback, network, type Standin, type StandinAnswer, type StandinRequest } from './kit.ts'

const values = { secretKey: 'ziina-token-standin', webhookSecret: 'ziina-hook-standin' }

interface Intent {
  id: string
  amount: number
  status: 'requires_payment_instrument' | 'completed' | 'failed'
  refunds: Map<string, number>
}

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
      const path = url.pathname.replace('/api', '')
      if (method === 'POST' && path === '/payment_intent') {
        const { amount } = JSON.parse(body) as { amount: number }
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
        const input = JSON.parse(body) as { id: string; payment_intent_id: string; amount: number }
        const intent = intents.get(input.payment_intent_id)
        if (!intent) return { status: 404, body: {} }
        if (!intent.refunds.has(input.id)) {
          if (given(intent) + input.amount > intent.amount) return { status: 400, body: {} }
          intent.refunds.set(input.id, input.amount)
        }
        return { body: { id: input.id, status: 'completed' } }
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
