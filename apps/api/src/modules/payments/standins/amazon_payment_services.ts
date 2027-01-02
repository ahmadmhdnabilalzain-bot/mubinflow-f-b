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
        const amount = Number(request.amount)
        if (!Number.isInteger(amount) || request.currency !== 'AED') return answer(request, '00002')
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
        const amount = Number(fields.amount)
        if (signature !== apsSignature(fields, values.requestPhrase, values.shaType)) return
        if (fields.access_code !== values.accessCode || fields.currency !== 'AED') return
        if (!/^[\w.-]{1,40}$/.test(reference) || !fields.customer_email || !Number.isInteger(amount)) return
        orders.set(reference, { amount, status: null, refunded: 0 })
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
