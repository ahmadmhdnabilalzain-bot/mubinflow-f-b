import { createPublicKey, createSign, createVerify, generateKeyPairSync } from 'node:crypto'
import { formatAed, parseAed } from '@mubinflow/core'
import { jsonCallback, network, type Standin, type StandinAnswer, type StandinRequest } from './kit.ts'

/** Two key pairs made when the test starts: the venue's, and the one PayBy keeps for this venue. */
const pair = () =>
  generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { format: 'der', type: 'spki' },
    privateKeyEncoding: { format: 'der', type: 'pkcs8' },
  })
const venue = pair()
const payby = pair()

const values = {
  partnerId: '200000000888',
  privateKey: venue.privateKey.toString('base64'),
  publicKey: payby.publicKey.toString('base64'),
}

interface Order {
  merchantOrderNo: string
  fils: number
  status: 'CREATED' | 'PAID_SUCCESS' | 'FAILURE'
}

export function signedByPayby(message: unknown) {
  const body = JSON.stringify(message)
  const key = { key: payby.privateKey, format: 'der', type: 'pkcs8' } as const
  return jsonCallback(body, { sign: createSign('RSA-SHA256').update(body).sign(key, 'base64') })
}

const standin: Standin = {
  values,
  open() {
    const orders = new Map<string, Order>()
    const refunds = new Map<string, { of: string; fils: number }>()
    const money = (fils: number) => ({ amount: Number(formatAed(fils)), currency: 'AED' })
    const shown = (o: Order) => ({
      merchantOrderNo: o.merchantOrderNo,
      status: o.status,
      totalAmount: money(o.fils),
      revoked: false,
      ...(o.status === 'PAID_SUCCESS'
        ? { paymentInfo: { cardInfo: { brand: 'VISA', issueCountry: 'AE' } } }
        : {}),
    })
    const ok = (body: unknown): StandinAnswer => ({
      body: { head: { applyStatus: 'SUCCESS', code: '0' }, body },
    })
    const no = (code: string): StandinAnswer => ({ body: { head: { applyStatus: 'FAIL', code } } })
    const refundedOf = (ref: string) =>
      [...refunds.values()].filter((r) => r.of === ref).reduce((sum, r) => sum + r.fils, 0)
    const handle = ({ url, headers, body }: StandinRequest): StandinAnswer => {
      const venueKey = createPublicKey({ key: venue.publicKey, format: 'der', type: 'spki' })
      const signed =
        headers['partner-id'] === values.partnerId &&
        createVerify('RSA-SHA256')
          .update(body)
          .verify(venueKey, headers.sign ?? '', 'base64')
      if (!signed) return { body: { head: { applyStatus: 'ERROR', code: '401' } } }
      const { requestTime, bizContent } = JSON.parse(body) as {
        requestTime: number
        bizContent: Record<string, unknown>
      }
      if (Math.abs(requestTime - Date.parse('2027-01-01T09:00:00Z')) > 15 * 60_000) return no('400')
      const path = url.pathname.replace('/sgs/api/acquire2', '')
      const order = orders.get(String(bizContent.merchantOrderNo ?? bizContent.originMerchantOrderNo))
      const amount = bizContent.totalAmount ?? bizContent.amount
      const asked = parseAed(String((amount as { amount?: number } | undefined)?.amount ?? 0))
      if (path === '/placeOrder') {
        if (String(bizContent.subject).length > 12) return no('400')
        const made: Order = {
          merchantOrderNo: String(bizContent.merchantOrderNo),
          fils: asked,
          status: 'CREATED',
        }
        orders.set(made.merchantOrderNo, made)
        const tokenUrl = `https://paypage.payby.com?ft=${made.merchantOrderNo}`
        return ok({ acquireOrder: shown(made), interActionParams: { tokenUrl } })
      }
      if (path === '/refund/getOrder') {
        const made = refunds.get(String(bizContent.refundMerchantOrderNo))
        return made ? ok({ refundOrder: { status: 'SUCCESS' } }) : no('62004')
      }
      if (!order) return no('62004')
      if (path === '/getOrder') return ok({ acquireOrder: shown(order) })
      if (path === '/cancelOrder') {
        if (order.status !== 'CREATED') return no(order.status === 'FAILURE' ? '62002' : '62001')
        order.status = 'FAILURE'
        return ok({ acquireOrder: shown(order) })
      }
      const id = String(bizContent.refundMerchantOrderNo)
      if (refunds.has(id)) return no('62017')
      if (order.status !== 'PAID_SUCCESS') return no('62015')
      if (refundedOf(order.merchantOrderNo) + asked > order.fils) return no('62006')
      refunds.set(id, { of: order.merchantOrderNo, fils: asked })
      return ok({ refundOrder: { status: 'SUCCESS' } })
    }
    const { send, requests } = network(handle)
    const get = (ref: string) => orders.get(ref) as Order
    return {
      send,
      requests,
      askedFils: (ref) => orders.get(ref)?.fils ?? null,
      pay: (ref) => {
        get(ref).status = 'PAID_SUCCESS'
      },
      decline: (ref) => {
        get(ref).status = 'FAILURE'
      },
      callback: (ref) => signedByPayby({ notify_id: `ntf-${ref}`, acquireOrder: shown(get(ref)) }),
      refundedFils: refundedOf,
    }
  },
}
export default standin
