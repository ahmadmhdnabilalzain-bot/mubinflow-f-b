import { formatAed, parseAed } from '@mubinflow/core'
import { hmacHex } from '../infrastructure/signature.ts'
import { jsonCallback, network, type Standin, type StandinAnswer, type StandinRequest } from './kit.ts'

const values = { profileId: '47170', secretKey: 'S-SERVER-KEY-STANDIN' }

/** Text of 1 to "most" characters, as PayTabs' documentation gives the field. */
const fits = (value: unknown, most: number) =>
  typeof value === 'string' && value.length >= 1 && value.length <= most

interface Sale {
  ref: string
  cart: string
  amount: number
  status: string
  refunded: number
}

const standin: Standin = {
  values,
  open() {
    const sales = new Map<string, Sale>()
    // The same cart id, amount and currency within two minutes is a "Duplicate Request". A test is over sooner.
    const asked = new Set<string>()
    const shown = (s: Sale) => ({
      tran_ref: s.ref,
      tran_type: 'Sale',
      profile_id: Number(values.profileId),
      cart_id: s.cart,
      cart_currency: 'AED',
      cart_amount: formatAed(s.amount),
      tran_currency: 'AED',
      tran_total: s.status === 'A' ? formatAed(s.amount) : '0',
      payment_result: { response_status: s.status, response_message: '-' },
      ...(s.status === 'A' ? { payment_info: { card_scheme: 'Visa' } } : {}),
    })
    const handle = ({ method, url, headers, body }: StandinRequest): StandinAnswer => {
      const input = JSON.parse(body || '{}') as Record<string, unknown>
      if (headers.authorization !== values.secretKey || input.profile_id !== Number(values.profileId)) {
        return {
          status: 401,
          body: { code: 1, message: 'Authentication failed. Check authentication header.' },
        }
      }
      const known = sales.get(String(input.tran_ref))
      const unknown = { status: 400, body: { code: 2, message: 'Transaction not found' } }
      if (method !== 'POST') return { status: 405, body: {} }
      if (url.pathname === '/payment/query') return known ? { body: shown(known) } : unknown
      if (url.pathname !== '/payment/request') return { status: 404, body: {} }
      // assumed: nothing but AED.
      if (input.cart_currency !== 'AED') {
        return { status: 400, body: { code: 206, message: 'Invalid currency code' } }
      }
      // assumed: the code for a bad field, and that an amount is a number above nothing with two decimals at most.
      const invalid = { status: 400, body: { code: 3, message: 'Invalid request' } }
      const text = String(input.cart_amount)
      if (typeof input.cart_amount !== 'number' || !/^\d+(\.\d{1,2})?$/.test(text)) return invalid
      const amount = parseAed(text)
      if (amount <= 0 || !fits(input.cart_id, 64) || !fits(input.cart_description, 128)) return invalid
      if (input.tran_class !== 'ecom' || !['sale', 'refund'].includes(String(input.tran_type))) return invalid
      const cart = `${input.cart_id} ${amount} ${input.cart_currency}`
      if (asked.has(cart)) return { status: 409, body: { code: 4, message: 'Duplicate Request' } }
      if (input.tran_type === 'refund') {
        if (known?.status !== 'A') return unknown
        asked.add(cart)
        // assumed: a refund of more than is left is answered as declined.
        if (known.refunded + amount > known.amount) {
          return { body: { tran_ref: 'TSTR', payment_result: { response_status: 'D' } } }
        }
        known.refunded += amount
        return { body: { tran_ref: 'TSTR', payment_result: { response_status: 'A' } } }
      }
      asked.add(cart)
      const sale = {
        ref: `TST${sales.size + 1}`,
        cart: String(input.cart_id),
        amount,
        status: 'P',
        refunded: 0,
      }
      sales.set(sale.ref, sale)
      return {
        body: { tran_ref: sale.ref, redirect_url: `https://secure.paytabs.com/payment/wr/${sale.ref}` },
      }
    }
    const { send, requests } = network(handle)
    const get = (ref: string) => sales.get(ref) as Sale
    return {
      send,
      requests,
      askedFils: (ref) => sales.get(ref)?.amount ?? null,
      pay: (ref) => {
        get(ref).status = 'A'
      },
      decline: (ref) => {
        get(ref).status = 'D'
      },
      callback(ref) {
        const body = JSON.stringify(shown(get(ref)))
        return jsonCallback(body, { signature: hmacHex(values.secretKey, body) })
      },
      refundedFils: (ref) => get(ref).refunded,
    }
  },
}
export default standin
