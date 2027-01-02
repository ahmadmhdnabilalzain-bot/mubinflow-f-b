import { formatAed, parseAed } from '@mubinflow/core'
import { jsonCallback, network, type Standin, type StandinAnswer, type StandinRequest } from './kit.ts'

const values = { secretKey: 'sk-mamo-standin' }

interface Link {
  id: string
  fils: number
  active: boolean
  charges: { id: string; status: string }[]
  refunded: number
}

const standin: Standin = {
  values,
  open() {
    const links = new Map<string, Link>()
    const usedKeys = new Set<string>()
    const shown = (link: Link) => ({
      id: link.id,
      payment_url: `https://business.mamopay.com/pay/${link.id}`,
      active: link.active,
      amount: Number(formatAed(link.fils)),
      amount_currency: 'AED',
      charges: link.charges.map((c) => ({
        ...c,
        amount: Number(formatAed(link.fils)),
        ...(c.status === 'captured' ? { payment_method: { type: 'CREDIT VISA', origin: 'UAE card' } } : {}),
      })),
    })
    const handle = ({ method, url, headers, body }: StandinRequest): StandinAnswer => {
      if (headers.authorization !== `Bearer ${values.secretKey}`) return { status: 403, body: {} }
      const path = url.pathname.replace('/manage_api/v1', '')
      const sent = body ? (JSON.parse(body) as Record<string, unknown>) : {}
      if (path === '/me') return { body: { identifier: 'MB-STANDIN' } }
      if (method === 'POST' && path === '/links') {
        if (typeof sent.title !== 'string' || sent.title.length > 50) return { status: 422, body: {} }
        const link: Link = {
          id: `MB-LINK-${links.size + 1}`,
          fils: parseAed(String(sent.amount)),
          active: true,
          charges: [],
          refunded: 0,
        }
        links.set(link.id, link)
        return { body: shown(link) }
      }
      const [, kind, id = '', action] = path.split('/')
      if (kind === 'links') {
        const link = links.get(id)
        if (!link) return { status: 404, body: {} }
        if (method === 'PATCH') link.active = sent.active !== false
        return { body: shown(link) }
      }
      const link = [...links.values()].find((l) => l.charges.some((c) => c.id === id))
      if (kind !== 'charges' || action !== 'refunds' || !link) return { status: 404, body: {} }
      const key = headers['idempotency-key']
      if (key && usedKeys.has(key)) {
        return { status: 409, body: { error_code: 'IDEMPOTENCY_KEY_NOT_UNIQUE' } }
      }
      const amount = parseAed(String(sent.amount))
      if (link.refunded + amount > link.fils) return { status: 422, body: {} }
      link.refunded += amount
      if (key) usedKeys.add(key)
      return { body: { refund_status: 'processing', refund_amount: sent.amount } }
    }
    const { send, requests } = network(handle)
    const get = (ref: string) => links.get(ref) as Link
    return {
      send,
      requests,
      askedFils: (ref) => links.get(ref)?.fils ?? null,
      pay: (ref) => {
        get(ref).charges.push({ id: `PAY-${ref}`, status: 'captured' })
      },
      decline: (ref) => {
        get(ref).charges.push({ id: `PAY-${ref}`, status: 'failed' })
        get(ref).active = false
      },
      callback: (ref) =>
        jsonCallback({
          event_type: 'payment.succeeded',
          status: 'captured',
          id: `PAY-${ref}`,
          payment_link_id: ref,
        }),
      refundedFils: (ref) => links.get(ref)?.refunded ?? 0,
    }
  },
}
export default standin
