import { createCipheriv, randomBytes } from 'node:crypto'
import { formatAed, parseAed } from '@mubinflow/core'
import { network, type Standin, type StandinAnswer, type StandinRequest } from './kit.ts'

const values = {
  secretKey: 'OGE4Mjk0MTc0ZDA1OTViYjAxNGQwNWQ4MjllNzAxZDF8c3RhbmRpbg==',
  entityId: '8a8294174d0595bb014d05d829cb01cd',
  webhookSecret: '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f',
}

interface Payment {
  ref: string
  fils: number
  checkoutId: string
  attempts: { id: string; code: string; at: number }[]
  refunded: number
}

/** The platform's formats for an amount and a currency (OPPWA API reference). */
const AMOUNT = /^[0-9]{1,10}(\.[0-9]{2})?$/
const CURRENCY = /^[A-Z]{3}$/

/** A notification as the platform sends it: the whole body encrypted, IV and tag in headers, all hex. */
export function notification(message: unknown, key = values.webhookSecret) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(key, 'hex'), iv)
  const body = Buffer.concat([cipher.update(JSON.stringify(message), 'utf8'), cipher.final()])
  return {
    rawBody: body.toString('hex'),
    headers: {
      'content-type': 'text/plain',
      'x-initialization-vector': iv.toString('hex'),
      'x-authentication-tag': cipher.getAuthTag().toString('hex'),
    },
    query: '',
  }
}

const standin: Standin = {
  values,
  open() {
    const payments = new Map<string, Payment>()
    let number = 0
    const result = (code: string, status = 200): StandinAnswer => ({
      status,
      body: { result: { code, description: 'stand-in' } },
    })
    const debit = (payment: Payment, attempt: Payment['attempts'][number]) => ({
      id: attempt.id,
      paymentType: 'DB',
      paymentBrand: 'VISA',
      amount: formatAed(payment.fils),
      currency: 'AED',
      merchantTransactionId: payment.ref,
      timestamp: new Date(attempt.at).toISOString(),
      result: { code: attempt.code },
    })
    const handle = ({ method, url, headers, body }: StandinRequest): StandinAnswer => {
      if (headers.authorization !== `Bearer ${values.secretKey}`) return result('800.900.300', 401)
      const form = new URLSearchParams(method === 'POST' ? body : url.search)
      if (form.get('entityId') !== values.entityId) return result('200.300.404', 400)
      if (method === 'POST') {
        const currency = form.get('currency') ?? ''
        const badAmount = !AMOUNT.test(form.get('amount') ?? '') || Number(form.get('amount')) <= 0
        if (badAmount || !CURRENCY.test(currency)) return result('200.300.404', 400)
        // assumed: the Entity ID takes dirhams only. Which currencies a channel takes is set up by HyperPay.
        if (currency !== 'AED') return result('600.200.500', 400)
      }
      if (url.pathname === '/v1/checkouts' && method === 'POST') {
        const ref = String(form.get('merchantTransactionId'))
        // 8 to 255 characters (OPPWA reference as Peach Payments publishes it). Not held to on a refund here.
        if (ref.length < 8 || ref.length > 255) return result('200.300.404', 400)
        if (form.get('paymentType') !== 'DB') return result('200.300.404', 400)
        const checkoutId = `CHK${++number}.uat01-vm-tx01`
        payments.set(ref, {
          ref,
          fils: parseAed(String(form.get('amount'))),
          checkoutId,
          attempts: [],
          refunded: 0,
        })
        return { body: { result: { code: '000.200.100' }, id: checkoutId } }
      }
      if (url.pathname === '/v1/query') {
        const payment = payments.get(String(form.get('merchantTransactionId')))
        if (!payment || payment.attempts.length === 0) return result('700.400.580', 400)
        return {
          body: { result: { code: '000.000.100' }, payments: payment.attempts.map((a) => debit(payment, a)) },
        }
      }
      const id = url.pathname.replace('/v1/payments/', '')
      const payment = [...payments.values()].find((p) => p.attempts.some((a) => a.id === id))
      if (!payment || form.get('paymentType') !== 'RF') return result('700.400.580', 400)
      const amount = parseAed(String(form.get('amount')))
      if (payment.refunded + amount > payment.fils) return result('700.400.200', 400)
      payment.refunded += amount
      return { body: { id: `RF${++number}`, paymentType: 'RF', result: { code: '000.000.000' } } }
    }
    const { send, requests } = network(handle)
    const attempt = (ref: string, code: string) =>
      payments.get(ref)?.attempts.push({ id: `PAY${++number}`, code, at: Date.parse('2027-01-01T09:00:00Z') })
    return {
      send,
      requests,
      askedFils: (ref) => payments.get(ref)?.fils ?? null,
      pay: (ref) => {
        attempt(ref, '000.100.110')
      },
      decline: (ref) => {
        attempt(ref, '800.100.151')
      },
      callback(ref) {
        const payment = payments.get(ref) as Payment
        const last = payment.attempts.at(-1)
        return last ? notification({ type: 'PAYMENT', payload: debit(payment, last) }) : null
      },
      refundedFils: (ref) => payments.get(ref)?.refunded ?? 0,
    }
  },
}
export default standin
