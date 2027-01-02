import { apsSignature } from '../infrastructure/gateways/amazon_payment_services.ts'
import { jsonCallback, network, type Standin, type StandinAnswer, type StandinRequest } from './kit.ts'

const values = {
  merchantIdentifier: 'STANDIN',
  accessCode: 'access_standin',
  requestPhrase: 'request_phrase_standin',
  responsePhrase: 'response_phrase_standin',
  shaType: 'sha256',
  customerEmail: 'payments@venue.example',
}

interface Order {
  amount: number
  /** Null until the guest did something: there is no transaction to ask about before that. */
  status: '14' | '13' | null
  refunded: number
}

/** Message codes, the last three digits: 001 missing, 002 invalid format, 007 duplicate, 008 signature. */
const REFERENCE = /^[\w.-]{1,40}$/
const AMOUNT = /^[1-9]\d*$/
const EMAIL = /^(?=.{1,254}$)[\w.+-]+@[\w-]+(\.[\w-]+)+$/
/** Letters, digits, space and ' / . _ - # : $, at most 150. */
const DESCRIPTION = /^[\p{L}\p{N} '/._#:$-]{0,150}$/u

const standin: Standin = {
  values,
  open() {
    const orders = new Map<string, Order>()
    const signed = (body: Record<string, string>) => ({
      ...body,
      signature: apsSignature(body, values.responsePhrase, values.shaType),
    })
    const answer = (
      request: Record<string, string>,
      code: string,
      more: Record<string, string> = {},
    ): StandinAnswer => {
      const { signature: _, ...echo } = request
      return { body: signed({ ...echo, response_code: code, status: code.slice(0, 2), ...more }) }
    }
    const handle = ({ url, body }: StandinRequest): StandinAnswer => {
      const request = JSON.parse(body) as Record<string, string>
      if (!url.pathname.endsWith('/FortAPI/paymentApi')) return { status: 404, body: '' }
      if (request.access_code !== values.accessCode) return answer(request, '00010')
      if (request.merchant_identifier !== values.merchantIdentifier) return answer(request, '00009')
      if (request.signature !== apsSignature(request, values.requestPhrase, values.shaType)) {
        return answer(request, '00008')
      }
      if (request.language !== 'en' && request.language !== 'ar') return answer(request, '00002')
      if (!REFERENCE.test(request.merchant_reference ?? '')) return answer(request, '00002')
      const order = orders.get(request.merchant_reference ?? '')
      if (request.query_command === 'CHECK_STATUS') {
        if (!order?.status) return answer(request, '11036')
        const taken = order.status === '14' ? order.amount : 0
        const last = order.refunded > 0 ? '06' : order.status
        return answer(request, '12000', {
          transaction_status: last,
          transaction_code: `${last}000`,
          captured_amount: String(taken),
          refunded_amount: String(order.refunded),
        })
      }
      if (request.command === 'REFUND') {
        if (order?.status !== '14') return answer(request, '07036')
        if (!AMOUNT.test(String(request.amount))) return answer(request, '00002')
        // assumed: a refund is in the currency of the purchase, and this stand-in only sells dirhams.
        if (request.currency !== 'AED') return answer(request, '00002')
        const amount = Number(request.amount)
        // assumed: the message code of a refund above what is left.
        if (order.refunded + amount > order.amount) return answer(request, '07048')
        order.refunded += amount
        return answer(request, '06000')
      }
      return answer(request, '00004')
    }
    const { send, requests } = network(handle)
    const order = (ref: string) => {
      const found = orders.get(ref)
      if (!found) throw new Error(`The stand-in has no order ${ref}`)
      return found
    }
    return {
      send,
      requests,
      /** The guest's browser posting the form, which is where the company first hears of an order. */
      submit(page) {
        if (page.kind !== 'post' || !page.action.endsWith('/FortAPI/paymentPage')) return
        const { signature, ...fields } = page.fields
        const reference = fields.merchant_reference ?? ''
        // A refused form only shows the guest an error page: no order comes of it.
        if (signature !== apsSignature(fields, values.requestPhrase, values.shaType)) return
        if (fields.access_code !== values.accessCode) return
        if (fields.merchant_identifier !== values.merchantIdentifier) return
        if (fields.command !== 'PURCHASE' || !['en', 'ar'].includes(fields.language ?? '')) return
        // assumed: dirhams only. The amount is in fils, a whole number above zero.
        if (fields.currency !== 'AED' || !AMOUNT.test(fields.amount ?? '')) return
        if (!REFERENCE.test(reference) || !EMAIL.test(fields.customer_email ?? '')) return
        if (!DESCRIPTION.test(fields.order_description ?? '')) return
        // merchant_reference is unique: a second form does not replace the order.
        if (!orders.has(reference)) {
          orders.set(reference, { amount: Number(fields.amount), status: null, refunded: 0 })
        }
      },
      askedFils: (ref) => orders.get(ref)?.amount ?? null,
      pay: (ref) => {
        order(ref).status = '14'
      },
      decline: (ref) => {
        order(ref).status = '13'
      },
      callback(ref) {
        const found = order(ref)
        const status = found.status ?? '19'
        return jsonCallback(
          signed({
            command: 'PURCHASE',
            merchant_identifier: values.merchantIdentifier,
            access_code: values.accessCode,
            merchant_reference: ref,
            amount: String(found.amount),
            currency: 'AED',
            fort_id: '149295435400084008',
            status,
            response_code: `${status}000`,
            response_message: 'Success',
          }),
        )
      },
      refundedFils: (ref) => orders.get(ref)?.refunded ?? 0,
    }
  },
}
export default standin
