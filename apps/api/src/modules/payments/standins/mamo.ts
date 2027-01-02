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

/** Mamo's API description 1.6: what a link and a refund may say. */
const CURRENCIES = ['AED', 'USD', 'EUR', 'GBP', 'SAR']
const LEAST_LINK = 2
const LEAST_REFUND = 1
/** assumed: two decimals at most; the description only says "number". */
const isAmount = (value: unknown, least: number): value is number =>
  typeof value === 'number' && value >= least && /^\d+(\.\d{1,2})?$/.test(String(value))
const isAddress = (value: unknown) => value === undefined || URL.canParse(String(value))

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
    const notValid = (message: string): StandinAnswer => ({
      status: 422,
      body: { messages: [message], error_code: 'VALIDATION_FAILED' },
    })
    const handle = ({ method, url, headers, body }: StandinRequest): StandinAnswer => {
      if (headers.authorization !== `Bearer ${values.secretKey}`) return { status: 403, body: {} }
      const path = url.pathname.replace('/manage_api/v1', '')
      const sent = body ? (JSON.parse(body) as Record<string, unknown>) : {}
      if (path === '/me') return { body: { identifier: 'MB-STANDIN' } }
      if (method === 'POST' && path === '/links') {
        const { title, description = '', amount, amount_currency: currency = 'AED' } = sent
        if (typeof title !== 'string' || title.length < 1 || title.length > 75) return notValid('title')
        if (typeof description !== 'string' || description.length > 75) return notValid('description')
        if (!isAmount(amount, LEAST_LINK)) return notValid('amount')
        if (!CURRENCIES.includes(String(currency))) return notValid('amount_currency')
        if (!isAddress(sent.return_url) || !isAddress(sent.failure_return_url)) return notValid('return_url')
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
      if (!isAmount(sent.amount, LEAST_REFUND)) return notValid('amount')
      const amount = parseAed(String(sent.amount))
      const captured = link.charges.some((c) => c.id === id && c.status === 'captured')
      if (!captured || link.refunded + amount > link.fils) return notValid('Can not refund this payment')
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
      // A message only once a card was tried: payment.succeeded or payment.failed.
      callback(ref) {
        const charge = links.get(ref)?.charges.at(-1)
        if (!charge) return null
        return jsonCallback({
          event_type: charge.status === 'captured' ? 'payment.succeeded' : 'payment.failed',
          status: charge.status,
          id: charge.id,
          payment_link_id: ref,
        })
      },
      refundedFils: (ref) => links.get(ref)?.refunded ?? 0,
    }
  },
}
export default standin
