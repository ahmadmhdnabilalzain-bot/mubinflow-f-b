import { network, type Standin, type StandinAnswer, type StandinRequest } from './kit.ts'

const values = { secretKey: 'sk_sbox_standin', prefix: 'abcd1234' }

const LOCALES =
  'ar da-DK de-DE el en-GB es-ES fi-FI fil-PH fr-FR hi-IN id-ID it-IT ja-JP ms-MY nb-NO nl-NL pt-PT sv-SE th-TH vi-VN zh-CN zh-HK zh-TW'.split(
    ' ',
  )

/** Minor units, at least 1. */
const isAmount = (value: unknown) => Number.isInteger(value) && (value as number) >= 1
/** A field that may be left out, and is no longer than "most" when it is there. */
const within = (value: string | undefined, most: number) => value === undefined || value.length <= most

interface Link {
  id: string
  reference: string
  amount: number
  status: 'Active' | 'Payment Received' | 'Expired'
  payment?: { id: string; status: string }
  refunds: Map<string, number>
}

const standin: Standin = {
  values,
  open() {
    const links = new Map<string, Link>()
    const once = new Map<string, StandinAnswer>()
    const given = (l: Link) => [...l.refunds.values()].reduce((a, b) => a + b, 0)
    const shown = (l: Link) => ({
      id: l.id,
      status: l.status,
      payment_id: l.payment?.id ?? 'undefined',
      amount: l.amount,
      currency: 'AED',
      reference: l.reference,
      _links: { redirect: { href: `https://pay.sandbox.checkout.com/link/${l.id}` } },
    })
    const handle = ({ method, url, headers, body }: StandinRequest): StandinAnswer => {
      if (headers.authorization !== `Bearer ${values.secretKey}`) return { status: 401, body: '' }
      if (url.host !== `${values.prefix}.api.sandbox.checkout.com`) return { status: 401, body: '' }
      const key = headers['cko-idempotency-key']
      const cache = `${url.pathname} ${key}`
      if (method === 'POST' && key && once.has(cache)) return once.get(cache) as StandinAnswer
      const answer = respond(method, url.pathname, body)
      if (key && (answer.status ?? 200) < 300) once.set(cache, answer)
      return answer
    }
    const respond = (method: string, path: string, body: string): StandinAnswer => {
      const [, resource, id = '', action] = path.split('/')
      if (method === 'POST' && resource === 'payment-links' && !id) {
        const input = JSON.parse(body) as {
          amount: number
          currency: string
          reference: string
          description?: string
          expires_in?: number
          return_url?: string
          locale?: string
          processing_channel_id?: string
          billing?: { address?: { country?: string } }
        }
        // The limits the official SDK writes beside each field of PaymentLinkRequest.
        const expires = input.expires_in ?? 86_400
        if (
          !isAmount(input.amount) ||
          !input.billing?.address?.country ||
          !within(input.reference, 50) ||
          !within(input.description, 100) ||
          !within(input.return_url, 255) ||
          !(Number.isInteger(expires) && expires >= 1 && expires <= 5_184_000) ||
          !LOCALES.includes(input.locale ?? 'en-GB') ||
          !/^(pc_\w{26})?$/.test(input.processing_channel_id ?? '') ||
          // assumed: an account that takes nothing but AED.
          input.currency !== 'AED'
        ) {
          return { status: 422, body: {} }
        }
        const link: Link = {
          id: `pl_${String(links.size + 1).padStart(12, '0')}`,
          reference: input.reference,
          amount: input.amount,
          status: 'Active',
          refunds: new Map(),
        }
        links.set(link.id, link)
        return { status: 201, body: shown(link) }
      }
      if (resource === 'payment-links') {
        const link = links.get(id)
        return link ? { body: shown(link) } : { status: 404, body: '' }
      }
      const link = [...links.values()].find((l) => l.payment?.id === id)
      if (!link?.payment) return { status: 404, body: '' }
      if (method === 'GET' && action === 'actions') {
        return {
          body: [...link.refunds].map(([reference, amount], i) => ({
            id: `act_${i + 1}`,
            type: 'Refund',
            approved: true,
            reference,
            amount,
          })),
        }
      }
      if (method === 'POST' && action === 'refunds') {
        const input = JSON.parse(body) as { amount: number; reference: string }
        if (!isAmount(input.amount)) return { status: 422, body: {} }
        const captured = link.payment.status === 'Declined' ? 0 : link.amount
        // assumed: the status and error code of a refund that is more than what is left.
        if (given(link) + input.amount > captured) {
          return { status: 422, body: { error_codes: ['refund_amount_exceeds_balance'] } }
        }
        link.refunds.set(input.reference, input.amount)
        return { status: 202, body: { action_id: `act_${link.refunds.size}`, reference: input.reference } }
      }
      const refunded = given(link)
      const paid = link.payment.status === 'Captured'
      return {
        body: {
          id: link.payment.id,
          status: refunded ? 'Partially Refunded' : link.payment.status,
          amount: link.amount,
          currency: 'AED',
          reference: link.reference,
          ...(paid ? { source: { scheme: 'Visa', issuer_country: 'AE' } } : {}),
          balances: { total_captured: paid ? link.amount : 0, total_refunded: refunded },
        },
      }
    }
    const { send, requests } = network(handle)
    const get = (ref: string) => links.get(ref) as Link
    return {
      send,
      requests,
      askedFils: (ref) => links.get(ref)?.amount ?? null,
      pay: (ref) =>
        Object.assign(get(ref), {
          status: 'Payment Received',
          payment: { id: `pay_${ref}`, status: 'Captured' },
        }),
      decline: (ref) =>
        Object.assign(get(ref), { status: 'Expired', payment: { id: `pay_${ref}`, status: 'Declined' } }),
      // The driver does not use callbacks of this company.
      callback: () => null,
      refundedFils: (ref) => given(get(ref)),
    }
  },
}
export default standin
