import { json, lost, refusedToConnect, type StandIn } from './stand-in.ts'

/** Stripe's PaymentIntents and one reader, as far as the driver talks to them. */
export default function stripe(): StandIn {
  const intents = new Map<string, { id: string; status: string }>()
  const byKey = new Map<string, string>()
  let action: object | null = null
  const stand: StandIn = {
    card: 'approve',
    loseAnswer: false,
    down: false,
    charges: 0,
    values: { secretKey: 'sk_test', readerId: 'tmr_1' },
    fetch: async (input, init) => {
      if (stand.down) refusedToConnect()
      const path = new URL(String(input)).pathname
      const form = new URLSearchParams(String(init?.body ?? ''))
      const key = (init?.headers as Record<string, string> | undefined)?.['idempotency-key']
      if (path === '/v1/payment_intents') {
        const id = byKey.get(key ?? '') ?? `pi_${intents.size + 1}`
        byKey.set(key ?? '', id)
        if (!intents.has(id)) intents.set(id, { id, status: 'requires_payment_method' })
        return json(intents.get(id))
      }
      if (path.endsWith('/process_payment_intent')) {
        const intent = intents.get(form.get('payment_intent') ?? '')
        if (intent?.status !== 'requires_payment_method') return json({}, 400)
        const status =
          stand.card === 'decline' ? 'failed' : stand.card === 'wait' ? 'in_progress' : 'succeeded'
        if (stand.card === 'approve') {
          intent.status = 'succeeded'
          stand.charges += 1
        }
        action = { status, process_payment_intent: { payment_intent: intent.id } }
        if (stand.loseAnswer) lost()
        return json({ action })
      }
      if (path.endsWith('/cancel_action')) {
        action = null
        return json({})
      }
      if (path.startsWith('/v1/terminal/readers/')) return json({ action })
      if (path === '/v1/refunds') return json({ status: 'succeeded' })
      const [, , , id, verb] = path.split('/')
      const intent = intents.get(id ?? '')
      if (!intent) return json({}, 404)
      if (verb === 'cancel') {
        if (intent.status === 'succeeded') return json({}, 400)
        intent.status = 'canceled'
      }
      if (intent.status !== 'succeeded') return json(intent)
      const used = { card_present: { brand: 'visa', country: 'AE' } }
      return json({ ...intent, latest_charge: { payment_method_details: used } })
    },
  }
  return stand
}
