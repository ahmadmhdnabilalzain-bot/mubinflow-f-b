import { formatAed, parseAed } from '@mubinflow/core'
import { telrCheck } from '../infrastructure/gateways/telr.ts'
import { network, type Standin, type StandinAnswer, type StandinRequest } from './kit.ts'

const values = { storeId: '12345', secretKey: 'telr-auth-standin', remoteKey: 'telr-remote-standin' }

interface Order {
  ref: string
  cart: string
  amount: number
  code: number
  refunded: number
}

const standin: Standin = {
  values,
  open() {
    const orders = new Map<string, Order>()
    const shown = (o: Order) => ({
      ref: o.ref,
      cartid: o.cart,
      amount: formatAed(o.amount),
      currency: 'AED',
      status: { code: o.code },
      ...(o.code === 3
        ? { transaction: { ref: `tr-${o.ref}`, status: 'A' }, card: { type: 'Visa Credit', country: 'AE' } }
        : o.code === -3
          ? { transaction: { ref: `tr-${o.ref}`, status: 'D' } }
          : {}),
    })
    const remote = (body: string): StandinAnswer => {
      const tag = (name: string) => new RegExp(`<${name}>([^<]*)</${name}>`).exec(body)?.[1] ?? ''
      const reply = (status: string, code: string) => ({
        body: `<?xml version="1.0"?><remote><auth><status>${status}</status><code>${code}</code><message>-</message><tranref>rf-1</tranref></auth></remote>`,
      })
      if (tag('store') !== values.storeId || tag('key') !== values.remoteKey) return reply('E', '01')
      const order = [...orders.values()].find((o) => `tr-${o.ref}` === tag('ref'))
      if (order?.code !== 3 || tag('type') !== 'refund') return reply('E', '22')
      const amount = parseAed(tag('amount'))
      if (order.refunded + amount > order.amount) return reply('E', '29')
      order.refunded += amount
      return reply('A', '00000')
    }
    const handle = ({ method, url, body }: StandinRequest): StandinAnswer => {
      if (method !== 'POST') return { status: 405, body: {} }
      if (url.pathname === '/gateway/remote.xml') return remote(body)
      const form = new URLSearchParams(body)
      if (url.pathname === '/gateway/savedcardslist.json') {
        const known =
          form.get('api_storeid') === values.storeId && form.get('api_authkey') === values.secretKey
        return { body: { SavedCardListResponse: known ? { Code: 200, data: [] } : { Code: 401 } } }
      }
      const error = { body: { error: { message: 'Invalid request', note: '-' } } }
      if (form.get('ivp_store') !== values.storeId || form.get('ivp_authkey') !== values.secretKey) {
        return error
      }
      if (form.get('ivp_method') === 'create') {
        const order = {
          ref: `ORDER${orders.size + 1}`,
          cart: String(form.get('ivp_cart')),
          amount: parseAed(String(form.get('ivp_amount'))),
          code: 1,
          refunded: 0,
        }
        orders.set(order.ref, order)
        return {
          body: {
            order: { ref: order.ref, url: `https://secure.telr.com/gateway/process.html?o=${order.ref}` },
          },
        }
      }
      const order = orders.get(form.get('order_ref') ?? '')
      return order ? { body: { order: shown(order) } } : error
    }
    const { send, requests } = network(handle)
    const get = (ref: string) => orders.get(ref) as Order
    return {
      send,
      requests,
      askedFils: (ref) => orders.get(ref)?.amount ?? null,
      pay: (ref) => {
        get(ref).code = 3
      },
      decline: (ref) => {
        get(ref).code = -3
      },
      callback(ref) {
        const order = get(ref)
        const form = new URLSearchParams({
          tran_store: values.storeId,
          tran_cartid: order.cart,
          tran_order: order.ref,
          tran_ref: `tr-${order.ref}`,
          tran_type: 'sale',
          tran_authstatus: order.code === 3 ? 'A' : 'D',
          tran_authcode: '123456',
          tran_authmessage: 'Authorised',
          tran_currency: 'AED',
          tran_amount: formatAed(order.amount),
        })
        form.set('tran_check', telrCheck(values.secretKey, form))
        return {
          rawBody: form.toString(),
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          query: '',
        }
      },
      refundedFils: (ref) => get(ref).refunded,
    }
  },
}
export default standin
