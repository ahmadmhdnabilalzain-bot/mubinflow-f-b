import { geideaSignature } from '../infrastructure/gateways/geidea.ts'
import { jsonCallback, network, type Standin, type StandinAnswer, type StandinRequest } from './kit.ts'

const values = { publicKey: 'public_standin', apiPassword: 'api_password_standin' }
const basic = `Basic ${Buffer.from(`${values.publicKey}:${values.apiPassword}`).toString('base64')}`

interface Payment {
  reference: string
  orderId: string
  /** Dirhams, as the company holds them. */
  amount: number
  /** Null until the guest did something: no order exists before that. */
  detail: 'Paid' | 'PayFailed' | null
  refunded: number
}

const standin: Standin = {
  values,
  open() {
    const payments = new Map<string, Payment>()
    const no = (detailedResponseCode: string, status = 200): StandinAnswer => ({
      status,
      body: { responseCode: '100', detailedResponseCode, responseMessage: 'Refused' },
    })
    const yes = (more: Record<string, unknown>): StandinAnswer => ({
      body: { responseCode: '000', detailedResponseCode: '000', ...more },
    })
    const detailOf = (p: Payment) => {
      if (p.refunded === 0) return p.detail
      return p.refunded >= Math.round(p.amount * 100) ? 'Refunded' : 'PartiallyRefunded'
    }
    const shown = (p: Payment) => ({
      orderId: p.orderId,
      merchantReferenceId: p.reference,
      merchantPublicKey: values.publicKey,
      status: p.detail === 'PayFailed' ? 'Failed' : 'Success',
      detailedStatus: detailOf(p),
      amount: p.amount,
      totalAmount: p.amount,
      totalCapturedAmount: p.detail === 'Paid' ? p.amount : 0,
      totalRefundedAmount: p.refunded / 100,
      currency: 'AED',
      ...(p.detail === 'Paid' ? { paymentMethod: { brand: 'visa', issuingCountry: 'ARE' } } : {}),
    })

    const handle = ({ method, url, headers, body }: StandinRequest): StandinAnswer => {
      if (headers.authorization !== basic) return { status: 401, body: {} }
      const path = url.pathname
      if (method === 'GET' && path === '/pgw/api/v1/direct/order') {
        const found = payments.get(url.searchParams.get('MerchantReferenceId') ?? '')
        return yes({ orders: found?.detail ? [shown(found)] : [] })
      }
      const request = JSON.parse(body) as Record<string, string>
      if (path === '/payment-intent/api/v2/direct/session') {
        const { amount = '', currency = '', merchantReferenceId = '', timestamp = '' } = request
        const expected = geideaSignature(
          values.apiPassword,
          values.publicKey,
          amount,
          currency,
          merchantReferenceId,
          timestamp,
        )
        if (request.signature !== expected) return no('023')
        if (!/^\d+\.\d\d$/.test(amount) || currency !== 'AED') return no('018')
        payments.set(merchantReferenceId, {
          reference: merchantReferenceId,
          orderId: `order-${payments.size + 1}`,
          amount: Number(amount),
          detail: null,
          refunded: 0,
        })
        return yes({ session: { id: `session-${payments.size}` } })
      }
      const payment = [...payments.values()].find((p) => p.orderId === request.orderId)
      if (!payment) return no('001', 404)
      if (path === '/pgw/api/v1/direct/refund') {
        const fils = Math.round(Number(request.refundAmount) * 100)
        if (payment.detail !== 'Paid' || payment.refunded + fils > Math.round(payment.amount * 100)) {
          return no('007')
        }
        payment.refunded += fils
        return yes({ order: shown(payment) })
      }
      return no('000', 404)
    }
    const { send, requests } = network(handle)
    const get = (ref: string) => payments.get(ref) as Payment
    return {
      send,
      requests,
      askedFils: (ref) => {
        const found = payments.get(ref)
        return found ? Math.round(found.amount * 100) : null
      },
      pay: (ref) => {
        get(ref).detail = 'Paid'
      },
      decline: (ref) => {
        get(ref).detail = 'PayFailed'
      },
      callback(ref) {
        const order = shown(get(ref))
        const timeStamp = '1/1/2027 9:00:00 AM'
        const signature = geideaSignature(
          values.apiPassword,
          values.publicKey,
          order.amount.toFixed(2),
          order.currency,
          order.orderId,
          order.status,
          order.merchantReferenceId,
          timeStamp,
        )
        return jsonCallback({ order, timeStamp, signature })
      },
      refundedFils: (ref) => payments.get(ref)?.refunded ?? 0,
    }
  },
}
export default standin
