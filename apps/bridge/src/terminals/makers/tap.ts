import type { Result } from '../../types.ts'
import { askJson, dirhams, NoAnswer, neverSent, Refused, untilKnown } from '../http.ts'
import type { MachineSetup, Terminal, TerminalDeps, TerminalMaker } from '../types.ts'

/**
 * Tap Payments: an "intent" for an amount is made for one machine, which asks the guest for the card. The intent's
 * own number says what became of it. Testing or live is chosen by the key.
 */

const BASE = 'https://api.tap.company/v2'

const STATES: Record<string, Result['result']> = {
  CAPTURED: 'approved',
  FAILED: 'declined',
  CANCELLED: 'cancelled',
}

interface Intent {
  id?: string
  status?: string
}

function connect({ values }: MachineSetup, deps: TerminalDeps): Terminal {
  const call = async (method: 'GET' | 'POST' | 'PUT', path: string, body?: object, key?: string) =>
    (await askJson(deps.fetch, `${BASE}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${values.secretKey ?? ''}`,
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(key ? { 'idempotency-key': key } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })) as Intent

  /** Null: still going on, or a state we do not know. An expired intent took nothing only when Tap says so. */
  const look = async (id: string): Promise<Result | null> => {
    const intent = await call('GET', `/intent/${encodeURIComponent(id)}`)
    const result = STATES[intent.status ?? '']
    if (result) return result === 'approved' ? { result, slip: id } : { result }
    return intent.status === 'EXPIRED' ? { result: 'cancelled' } : null
  }

  return {
    async sale(reference, amountFils) {
      const body = {
        scope: 'CHARGE',
        idempotent: reference,
        merchant: { id: values.merchantId, terminal_id: values.terminalId },
        order: { amount: dirhams(amountFils), currency: 'AED' },
        // Tap demands an address for its notices. We ask Tap ourselves instead of waiting for them.
        post: { url: deps.server },
        metadata: { reference },
      }
      const make = () => call('POST', '/intent/', body, reference)
      let intent: Intent
      let lost = false
      try {
        // Sent once more after a lost answer: Tap makes one intent for one "idempotent" string.
        intent = await make().catch((error) => {
          if (!(error instanceof NoAnswer)) throw error
          lost = true
          return make()
        })
      } catch (error) {
        // A "no" to the second try says nothing about the first, which may have reached the machine.
        if (error instanceof Refused && !lost) throw neverSent(`Tap refused the request (${error.status})`)
        if (!lost && !(error instanceof NoAnswer)) throw error
        return { result: 'unsure', error: 'no_answer' }
      }
      const id = intent.id
      if (!id) return { result: 'unsure', error: 'no_id' }
      deps.notes.set(reference, id)
      return untilKnown(deps.sleep, 60, () => look(id))
    },
    async cancel(reference) {
      const id = deps.notes.get(reference)
      if (!id) return { result: 'failed', error: 'unknown_here' }
      await call('PUT', `/intent/${encodeURIComponent(id)}/cancel`, {})
      return { result: 'done' }
    },
    async inquire(reference) {
      const id = deps.notes.get(reference)
      if (!id) return { result: 'unsure', error: 'unknown_here' }
      return untilKnown(deps.sleep, 3, () => look(id))
    },
  }
}

const maker: TerminalMaker = {
  id: 'tap',
  name: { en: 'Tap Payments', ar: 'تاب للمدفوعات (Tap)' },
  fields: [
    { key: 'secretKey', label: { en: 'Secret API key', ar: 'المفتاح السري' }, secret: true },
    { key: 'merchantId', label: { en: 'Merchant ID', ar: 'رقم التاجر (Merchant ID)' }, secret: false },
    { key: 'terminalId', label: { en: 'Terminal ID', ar: 'رقم الجهاز (Terminal ID)' }, secret: false },
  ],
  reach: 'cloud',
  can: { sale: true, cancel: true, inquiry: true, refund: false, void: false, tip: false, preauth: false },
  confirmed: false,
  sources: [
    'https://www.npmjs.com/package/@tap-payments/node 0.1.4 (Intents), read 2027-01-02',
    'https://developers.tap.company/docs/overview-of-acceptance-smartpos, read 2027-01-02 as a search summary only',
  ],
  connect,
}
export default maker
