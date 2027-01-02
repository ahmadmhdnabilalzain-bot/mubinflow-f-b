import type { Result } from '../../types.ts'
import { askJson, NoAnswer, neverSent, Refused, untilKnown } from '../http.ts'
import type { MachineSetup, Terminal, TerminalDeps, TerminalMaker } from '../types.ts'

/**
 * Stripe Terminal, driven from a server: a PaymentIntent is made, handed to the reader, and asked about until it is
 * paid. An intent that is cancelled can never be charged, which is how a doubt is ended for certain.
 */

const BASE = 'https://api.stripe.com'

interface Intent {
  id?: string
  status?: string
  latest_charge?: {
    payment_method_details?: { card_present?: { brand?: string | null; country?: string | null } }
  } | null
}
interface Reader {
  action?: {
    type?: string
    status?: string
    failure_code?: string
    process_payment_intent?: { payment_intent?: string }
  } | null
}

function connect({ values }: MachineSetup, deps: TerminalDeps): Terminal {
  const reader = encodeURIComponent(values.readerId ?? '')
  const call = async <T>(method: 'GET' | 'POST', path: string, form?: Record<string, string>, key?: string) =>
    (await askJson(deps.fetch, `${BASE}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${values.secretKey ?? ''}`,
        ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
        ...(key ? { 'idempotency-key': key } : {}),
      },
      ...(form ? { body: new URLSearchParams(form).toString() } : {}),
    })) as T

  const intentOf = (id: string) => call<Intent>('GET', `/v1/payment_intents/${encodeURIComponent(id)}`)

  /** True when Stripe says the intent is cancelled, so it can never be charged. */
  const shut = async (id: string): Promise<boolean> => {
    const done = await call<Intent>('POST', `/v1/payment_intents/${encodeURIComponent(id)}/cancel`, {}).catch(
      () => null,
    )
    return done?.status === 'canceled'
  }

  /** The card is on the charge. Not getting it leaves an approved payment approved. */
  const approved = async (id: string): Promise<Result> => {
    const said: Result = { result: 'approved', slip: id }
    try {
      const path = `/v1/payment_intents/${encodeURIComponent(id)}?expand[]=latest_charge`
      const used = (await call<Intent>('GET', path)).latest_charge?.payment_method_details?.card_present
      const card = {
        ...(used?.brand ? { brand: used.brand } : {}),
        ...(used?.country ? { country: used.country } : {}),
      }
      return Object.keys(card).length > 0 ? { ...said, card } : said
    } catch (error) {
      if (!(error instanceof Refused || error instanceof NoAnswer)) throw error
      return said
    }
  }

  /** Null: still going on, or not known yet. */
  const look = async (id: string): Promise<Result | null> => {
    const intent = await intentOf(id)
    if (intent.status === 'succeeded') return approved(id)
    if (intent.status === 'canceled') return { result: 'cancelled' }
    if (intent.status !== 'requires_payment_method') return null
    const { action } = await call<Reader>('GET', `/v1/terminal/readers/${reader}`)
    if (action?.process_payment_intent?.payment_intent !== id || action.status !== 'failed') return null
    // The card was turned down: shut the intent, so that no later tap can pay it.
    return (await shut(id)) ? { result: 'declined' } : null
  }

  /** After the last question: if the intent can still be cancelled, nothing was charged. */
  const end = async (id: string, said: Result): Promise<Result> =>
    said.result === 'unsure' && (await shut(id)) ? { result: 'cancelled' } : said

  return {
    async sale(reference, amountFils) {
      let id: string
      try {
        const made = await call<Intent>(
          'POST',
          '/v1/payment_intents',
          {
            amount: String(amountFils),
            currency: 'aed',
            'payment_method_types[]': 'card_present',
            capture_method: 'automatic',
            'metadata[reference]': reference,
          },
          `pi:${reference}`,
        )
        if (!made.id) throw new NoAnswer('Stripe gave no payment')
        id = made.id
      } catch (error) {
        // Nothing was handed to the reader yet, so no card can have been charged.
        if (error instanceof Refused || error instanceof NoAnswer) {
          throw neverSent(error instanceof Refused ? `Stripe refused (${error.status})` : error.message)
        }
        throw error
      }
      deps.notes.set(reference, id)
      try {
        await call(
          'POST',
          `/v1/terminal/readers/${reader}/process_payment_intent`,
          { payment_intent: id },
          `process:${reference}`,
        )
      } catch (error) {
        // A time-out of the reader can be wrong: it may have the payment. A refusal too is checked, not believed.
        if (error instanceof Refused) {
          const now = await intentOf(id).catch(() => null)
          if (now?.status === 'requires_payment_method' && (await shut(id))) {
            throw neverSent(`The reader did not take the payment (${error.status})`)
          }
        } else if (!(error instanceof NoAnswer)) {
          // Not delivered at all: the intent is shut and nothing was charged.
          await shut(id)
          throw error
        }
      }
      return end(id, await untilKnown(deps.sleep, 60, () => look(id)))
    },
    async cancel(reference) {
      await call('POST', `/v1/terminal/readers/${reader}/cancel_action`, {})
      const id = deps.notes.get(reference)
      if (id) await shut(id)
      return { result: 'done' }
    },
    async inquire(reference) {
      const id = deps.notes.get(reference)
      // Made on another computer, or never made: only a person can tell.
      if (!id) return { result: 'unsure', error: 'unknown_here' }
      const said = await untilKnown(deps.sleep, 3, () => look(id))
      const { action } =
        said.result === 'unsure' ? await call<Reader>('GET', `/v1/terminal/readers/${reader}`) : {}
      const busy = action?.status === 'in_progress' && action.process_payment_intent?.payment_intent === id
      // Never while the reader is still waiting for the card.
      return busy ? said : end(id, said)
    },
    async refund(reference, slip, amountFils) {
      try {
        const refund = await call<{ status?: string }>(
          'POST',
          '/v1/refunds',
          { payment_intent: slip, amount: String(amountFils) },
          `refund:${reference}`,
        )
        return refund.status === 'succeeded' || refund.status === 'pending'
          ? { result: 'approved' }
          : { result: 'declined' }
      } catch (error) {
        if (error instanceof Refused) return { result: 'failed', error: `stripe_${error.status}` }
        if (!(error instanceof NoAnswer)) throw error
        return { result: 'unsure', error: 'no_answer' }
      }
    },
  }
}

const maker: TerminalMaker = {
  id: 'stripe',
  name: { en: 'Stripe Terminal', ar: 'سترايب تيرمينال (Stripe Terminal)' },
  fields: [
    {
      key: 'secretKey',
      label: { en: 'Secret key', ar: 'المفتاح السري' },
      hint: {
        en: 'In the UAE, Stripe must first have given your account access to card readers',
        ar: 'في الإمارات، يجب أن تمنح سترايب حسابك صلاحية أجهزة البطاقات أولاً',
      },
      secret: true,
    },
    { key: 'readerId', label: { en: 'Reader ID (tmr_…)', ar: 'رقم القارئ (tmr_…)' }, secret: false },
  ],
  reach: 'cloud',
  can: { sale: true, cancel: true, inquiry: true, refund: true, void: false, tip: false, preauth: false },
  confirmed: false,
  sources: [
    'https://github.com/stripe/openapi latest/openapi.spec3.json (API 2026-12-16), read 2027-01-02',
    'latest_charge.payment_method_details.card_present.brand and .country: stripe npm 23.4.0 types (Charges.d.ts), seen 2027-01-02',
    'https://docs.stripe.com/terminal/payments/regional?integration-country=AE, read 2027-01-02 as a search summary only: private preview in the UAE',
  ],
  connect,
}
export default maker
