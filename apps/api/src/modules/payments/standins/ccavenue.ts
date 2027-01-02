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

/** Numeric(12,2). */
const AMOUNT = /^\d{1,10}(\.\d{1,2})?$/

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
      // API guide 1.2: both are required with every command.
      if (form.get('request_type') !== 'JSON' || !['1.1', '1.2'].includes(form.get('version') ?? '')) {
        return failed('51000', 'Invalid parameters')
      }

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
          ...(order.status === 'Shipped' ? { order_card_name: 'MasterCard' } : {}),
          status: 0,
          error_code: '',
        })
      }
      if (form.get('command') === 'refundOrder') {
        const order = [...orders.values()].find((o) => o.reference === request.reference_no)
        // 51015 amount not a number and 51310 unknown reference are the guide's codes. assumed: the others.
        const no = (reason: string, error_code = '51014') =>
          ok({ Refund_Order_Result: { reason, error_code, refund_status: 1 } })
        if (!order) return no('Reference number: Invalid Parameter', '51310')
        if (order.status !== 'Shipped') return no('Order is not refundable')
        if (!/^[a-z0-9]{1,30}$/i.test(request.refund_ref_no ?? '')) return no('Invalid refund reference')
        if (order.refunds.has(request.refund_ref_no as string)) return no('Duplicate refund reference')
        if (!AMOUNT.test(request.refund_amount ?? '')) return no('Amount must be Numeric', '51015')
        const amount = parseAed(request.refund_amount as string)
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
      altered(page, change) {
        if (page.kind !== 'post') return page
        const plain = decrypt(page.fields.encRequest ?? '') ?? ''
        return { ...page, fields: { ...page.fields, encRequest: encrypt(change(plain)) } }
      },
      submit(page) {
        if (page.kind !== 'post') throw new Error('CCAvenue takes a posted form')
        if (new URL(page.action).host !== 'secure.ccavenue.ae') throw new Error('Posted to the wrong place')
        if (page.fields.access_code !== values.accessCode) throw new Error('Unknown access code')
        const plain = decrypt(page.fields.encRequest ?? '')
        if (plain === null) throw new Error('Not encrypted with the working key')
        const form = new URLSearchParams(plain)
        const ref = form.get('order_id') ?? ''
        if (form.get('merchant_id') !== values.merchantId) throw new Error('Unknown merchant')
        // A refused order only shows the guest an error page: nothing comes of it.
        // Integration document: order_id is 30 letters, digits, "-", "/" or "_"; amount is Numeric(12,2).
        const amount = form.get('amount') ?? ''
        if (!/^[\w/-]{1,30}$/.test(ref) || !AMOUNT.test(amount) || parseAed(amount) <= 0) return
        // assumed: dirhams only.
        if (form.get('currency') !== 'AED') return
        if (!form.get('redirect_url') || !form.get('cancel_url') || !form.get('language')) return
        // The company does not check that order_id is new. A paid order stays as it is.
        if (orders.get(ref)?.status === 'Shipped') return
        orders.set(ref, {
          reference: `30900${orders.size + 1}`,
          amount: parseAed(amount),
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
      // CCAvenue posts an answer through the guest's browser. The driver does not read it: the company is asked.
      callback: () => null,
      refundedFils: (ref) => orders.get(ref)?.refunded ?? 0,
    }
  },
} satisfies Standin
export default standin
