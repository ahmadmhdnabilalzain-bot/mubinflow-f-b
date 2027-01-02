import { jsonCallback, network, type Standin, type StandinAnswer, type StandinRequest } from './kit.ts'

const values = { secretKey: 'sk_test_tapStandin' }

/**
 * Dirhams with two decimals at most (Tap's plugins write AED so), and not under 0.10 (a community library's minimum).
 * Null: refused.
 */
function filsOf(amount: unknown): number | null {
  if (typeof amount !== 'number' || !/^\d+(\.\d{1,2})?$/.test(String(amount))) return null
  const fils = Math.round(amount * 100)
  return fils >= 10 ? fils : null
}

interface Charge {
  id: string
  amount: number
  status: string
  refunded: number
}

const standin: Standin = {
  values,
  open() {
    const charges = new Map<string, Charge>()
    const once = new Map<string, StandinAnswer>()
    const error = (status: number): StandinAnswer => ({
      status,
      body: { errors: [{ code: String(status), description: 'no' }] },
    })
    const shown = (c: Charge) => ({
      object: 'charge',
      id: c.id,
      status: c.status,
      amount: c.amount / 100,
      currency: 'AED',
      ...(c.status === 'CAPTURED' ? { card: { brand: 'VISA', scheme: 'VISA' } } : {}),
      transaction: { url: `https://sandbox.payments.tap.company/${c.id}` },
    })
    const handle = ({ method, url, headers, body }: StandinRequest): StandinAnswer => {
      if (headers.authorization !== `Bearer ${values.secretKey}`) return error(401)
      const [, , resource, id = ''] = url.pathname.split('/')
      if (method === 'GET' && resource === 'charges') {
        const charge = charges.get(id)
        return charge ? { body: shown(charge) } : error(404)
      }
      if (method !== 'POST') return error(404)
      const input = JSON.parse(body) as {
        amount: number
        currency: string
        charge_id?: string
        reason?: string
        reference?: { idempotent?: string }
        customer?: { first_name?: string; email?: string }
        source?: { id?: string }
        redirect?: { url?: string }
        transaction?: { expiry?: { period?: number; type?: string } }
      }
      const key = `${resource} ${input.reference?.idempotent}`
      const before = input.reference?.idempotent ? once.get(key) : undefined
      if (before) return before
      // assumed: nothing but AED.
      const fils = filsOf(input.amount)
      if (fils === null || input.currency !== 'AED') return error(400)
      let answer: StandinAnswer
      if (resource === 'charges') {
        if (!input.customer?.first_name || !input.customer.email || !input.source?.id) return error(400)
        if (!input.redirect?.url) return error(400)
        // A page lasts 5 to 60 minutes (community library).
        const expiry = input.transaction?.expiry
        const period = expiry?.period ?? 30
        if (expiry && (expiry.type !== 'MINUTE' || period < 5 || period > 60)) return error(400)
        const charge = { id: `chg_TS${charges.size + 1}`, amount: fils, status: 'INITIATED', refunded: 0 }
        charges.set(charge.id, charge)
        answer = { body: shown(charge) }
      } else {
        const charge = charges.get(input.charge_id ?? '')
        if (!charge || !input.reason) return error(400)
        // assumed: the status of a refund that is more than what is left.
        if (charge.status !== 'CAPTURED' || charge.refunded + fils > charge.amount) return error(400)
        charge.refunded += fils
        answer = { body: { object: 'refund', id: `re_${charge.refunded}`, status: 'PENDING' } }
      }
      once.set(key, answer)
      return answer
    }
    const { send, requests } = network(handle)
    const get = (ref: string) => charges.get(ref) as Charge
    return {
      send,
      requests,
      askedFils: (ref) => charges.get(ref)?.amount ?? null,
      pay: (ref) => {
        get(ref).status = 'CAPTURED'
      },
      decline: (ref) => {
        get(ref).status = 'DECLINED'
      },
      // Tap also sends a "hashstring" header. The driver does not rely on it, so none is made up here.
      callback: (ref) => jsonCallback(shown(get(ref))),
      refundedFils: (ref) => charges.get(ref)?.refunded ?? 0,
    }
  },
}
export default standin
