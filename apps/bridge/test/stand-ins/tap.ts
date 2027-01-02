import { json, lost, refusedToConnect, type StandIn } from './stand-in.ts'

/** Tap's intents, as far as the driver talks to them. */
export default function tap(): StandIn {
  const intents = new Map<string, { id: string; status: string }>()
  const byString = new Map<string, string>()
  const stand: StandIn = {
    card: 'approve',
    loseAnswer: false,
    down: false,
    charges: 0,
    values: { secretKey: 'sk_test', merchantId: 'm_1', terminalId: 'terminal_1' },
    fetch: async (input, init) => {
      if (stand.down) refusedToConnect()
      const path = new URL(String(input)).pathname
      if (init?.method === 'POST') {
        const { idempotent } = JSON.parse(String(init.body))
        let id = byString.get(idempotent)
        if (!id) {
          id = `intent_${intents.size + 1}`
          byString.set(idempotent, id)
          const status = { approve: 'CAPTURED', decline: 'FAILED', wait: 'IN_PROGRESS' }[stand.card]
          if (stand.card === 'approve') stand.charges += 1
          intents.set(id, { id, status })
        }
        if (stand.loseAnswer) lost()
        return json(intents.get(id))
      }
      const intent = intents.get(path.split('/')[3] ?? '')
      if (!intent) return json({}, 404)
      if (init?.method === 'PUT') intent.status = 'CANCELLED'
      return json(intent)
    },
  }
  return stand
}
