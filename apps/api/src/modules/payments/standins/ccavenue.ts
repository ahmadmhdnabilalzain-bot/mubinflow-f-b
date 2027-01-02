import { createCipheriv, createDecipheriv, createHash } from 'node:crypto'
import { formatAed, parseAed } from '@mubinflow/core'
import type { PayPage } from '../infrastructure/gateway.ts'
import { network, type Standin, type StandinAnswer, type StandinRequest, type StandinWorld } from './kit.ts'

const values = {
  merchantId: '45990',
  accessCode: 'AVSTANDIN00000000',
  workingKey: '0123456789ABCDEF0123456789ABCDEF',
}

const key = createHash('md5').update(values.workingKey).digest()
const iv = Buffer.from(Array.from({ length: 16 }, (_, i) => i))

const encrypt = (text: string) => {
  const cipher = createCipheriv('aes-128-cbc', key, iv)
  return Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]).toString('hex')
}
/** Null when it was not encrypted with this merchant's working key. */
const decrypt = (hex: string): string | null => {
  try {
    const decipher = createDecipheriv('aes-128-cbc', key, iv)
    return Buffer.concat([decipher.update(hex, 'hex'), decipher.final()]).toString('utf8')
  } catch {
    return null
  }
}

interface Order {
  /** CCAvenue's own number of it. */
  reference: string
  amount: number
  status: 'Initiated' | 'Shipped' | 'Successful' | 'Unsuccessful' | 'Aborted'
  refunded: number
  refunds: Set<string>
}

export interface CcavenueWorld extends StandinWorld {
  /** The guest's browser sends the form: only now does the company hear of the order. */
  submit(page: PayPage): void
  /** Puts an order into a state the guest cannot reach by paying or being declined. */
  set(ref: string, status: Order['status']): void
}

const standin = {
  values,
  open(): CcavenueWorld {
    const orders = new Map<string, Order>()

    const failed = (code: string, message: string): StandinAnswer => ({
      body: `status=1&enc_response=${message}&enc_error_code=${code}`,
    })
    const ok = (body: unknown): StandinAnswer => ({
      body: `status=0&enc_response=${encrypt(JSON.stringify(body))}\r\n`,
    })

    const handle = ({ method, url, body }: StandinRequest): StandinAnswer => {
      if (method !== 'POST' || url.href !== 'https://login.ccavenue.ae/apis/servlet/DoWebTrans') {
        return { status: 404, body: '' }
      }
      const form = new URLSearchParams(body)
      if (form.get('access_code') !== values.accessCode)
        return failed('51407', 'Access_code: Invalid Parameter')
      const plain = decrypt(form.get('enc_request') ?? '')
      if (plain === null) return failed('51000', 'Decryption failed')
      const request = JSON.parse(plain) as Record<string, string>

      if (form.get('command') === 'orderStatusTracker') {
        const ref = request.order_no ?? ''
        const order = orders.get(ref)
        if (!order) {
          return ok({ status: 1, error_desc: 'No matching records found', error_code: '51308' })
        }
        return ok({
          reference_no: order.reference,
          order_no: ref,
          order_status: order.status,
          order_amt: Number(formatAed(order.amount)),
          order_currncy: 'AED',
          status: 0,
          error_code: '',
        })
      }
      if (form.get('command') === 'refundOrder') {
        const order = [...orders.values()].find((o) => o.reference === request.reference_no)
        const no = (reason: string) =>
          ok({ Refund_Order_Result: { reason, error_code: '51014', refund_status: 1 } })
        if (order?.status !== 'Shipped') return no('Order is not refundable')
        if (!/^[a-z0-9]{1,30}$/i.test(request.refund_ref_no ?? '')) return no('Invalid refund reference')
        if (order.refunds.has(request.refund_ref_no as string)) return no('Duplicate refund reference')
        const amount = parseAed(request.refund_amount ?? '')
        if (amount <= 0 || order.refunded + amount > order.amount) return no('Invalid refund amount')
        order.refunded += amount
        order.refunds.add(request.refund_ref_no as string)
        return ok({ Refund_Order_Result: { reason: '', error_code: '', refund_status: 0 } })
      }
      return failed('51001', 'Invalid command')
    }

    const { send, requests } = network(handle)
    const get = (ref: string) => {
      const order = orders.get(ref)
      if (!order) throw new Error(`The stand-in has no order ${ref}`)
      return order
    }
    return {
      send,
      requests,
      submit(page) {
        if (page.kind !== 'post') throw new Error('CCAvenue takes a posted form')
        if (new URL(page.action).host !== 'secure.ccavenue.ae') throw new Error('Posted to the wrong place')
        if (page.fields.access_code !== values.accessCode) throw new Error('Unknown access code')
        const plain = decrypt(page.fields.encRequest ?? '')
        if (plain === null) throw new Error('Not encrypted with the working key')
        const form = new URLSearchParams(plain)
        const ref = form.get('order_id') ?? ''
        if (form.get('merchant_id') !== values.merchantId) throw new Error('Unknown merchant')
        if (!/^[a-z0-9]{1,30}$/i.test(ref) || form.get('currency') !== 'AED') throw new Error('Bad order')
        orders.set(ref, {
          reference: `30900${orders.size + 1}`,
          amount: parseAed(form.get('amount') ?? ''),
          status: 'Initiated',
          refunded: 0,
          refunds: new Set(),
        })
      },
      set: (ref, status) => {
        get(ref).status = status
      },
      askedFils: (ref) => orders.get(ref)?.amount ?? null,
      pay: (ref) => {
        get(ref).status = 'Shipped'
      },
      decline: (ref) => {
        get(ref).status = 'Unsuccessful'
      },
      callback(ref) {
        const order = get(ref)
        const answer = new URLSearchParams({
          order_id: ref,
          tracking_id: order.reference,
          order_status: order.status === 'Shipped' ? 'Success' : 'Failure',
          currency: 'AED',
          amount: formatAed(order.amount),
        }).toString()
        return {
          rawBody: new URLSearchParams({ encResp: encrypt(answer) }).toString(),
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          query: '',
        }
      },
      refundedFils: (ref) => orders.get(ref)?.refunded ?? 0,
    }
  },
} satisfies Standin
export default standin
