import {
  addressOf,
  callGateway,
  type Fetch,
  type GatewayCompany,
  GatewayRefused,
  type GatewayStatus,
  GatewayUnreachable,
  type PaymentGateway,
  readNothing,
} from '../gateway.ts'

/**
 * Tamara, pay later. The in-store checkout of Tamara's PHP library: it needs the guest's mobile number and gives a
 * link for the guest's phone. An approved order is authorised and then captured in full. Never run against the real
 * service.
 *
 * Not confirmed from a source:
 * - Which fields an in-store session and a capture must have.
 * - How long an approved order waits to be authorised.
 * - The in-store code to scan (POST /checkout/in-store): it is not in Tamara's library, so it is not used.
 */

const ADDRESSES = { test: 'https://api-sandbox.tamara.co', live: 'https://api.tamara.co' }

interface Order {
  order_id?: string
  status?: string
  total_amount?: { amount?: number; currency?: string }
}

const money = (fils: number) => ({ amount: Number((fils / 100).toFixed(2)), currency: 'AED' })
const FAILED = ['declined', 'expired', 'canceled']
const PAID = ['fully_captured', 'partially_refunded', 'fully_refunded']

export function tamaraGateway(token: string, base: string, send: Fetch, now: Date): PaymentGateway {
  const call = async (method: 'GET' | 'POST', path: string, body?: unknown) =>
    await callGateway(send, `${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
  /** Our reference holds Tamara's order and checkout: "order~checkout". */
  const parts = (ref: string) => ref.split('~') as [string, string | undefined]
  const order = async (id: string) =>
    (await call('GET', `/merchants/orders/${encodeURIComponent(id)}`)) as Order

  const status = async (ref: string): Promise<GatewayStatus> => {
    const [id] = parts(ref)
    let current = await order(id)
    if (current.status === 'approved') {
      await call('POST', `/orders/${encodeURIComponent(id)}/authorise`, {})
      current = await order(id)
    }
    if (current.status === 'authorised') {
      await call('POST', '/payments/capture', {
        order_id: id,
        total_amount: current.total_amount,
        shipping_info: { shipped_at: now.toISOString(), shipping_company: 'In store' },
      })
      current = await order(id)
    }
    const { amount, currency } = current.total_amount ?? {}
    const named = currency ? { currency } : {}
    if (PAID.includes(current.status ?? '') && amount !== undefined) {
      return { state: 'paid', amountFils: Math.round(amount * 100), ...named }
    }
    return { state: FAILED.includes(current.status ?? '') ? 'failed' : 'pending', amountFils: null, ...named }
  }

  return {
    check: () => readNothing(() => order('00000000-0000-0000-0000-000000000000')),
    async createPayment(input) {
      if (!input.phone) throw new GatewayRefused('Tamara needs the mobile number of the guest')
      const made = (await call('POST', '/checkout/in-store-session', {
        order_reference_id: input.paymentId,
        order_number: input.paymentId,
        total_amount: money(input.amountFils),
        phone_number: input.phone,
        locale: input.language === 'ar' ? 'ar_SA' : 'en_US',
        items: [
          {
            reference_id: input.paymentId,
            type: 'Physical',
            name: input.description,
            sku: 'bill',
            quantity: 1,
            total_amount: money(input.amountFils),
          },
        ],
      })) as { order_id?: string; checkout_id?: string; checkout_deeplink?: string }
      if (!made.order_id || !made.checkout_id || !made.checkout_deeplink) {
        throw new GatewayUnreachable('Tamara did not give a checkout')
      }
      return { ref: `${made.order_id}~${made.checkout_id}`, payUrl: made.checkout_deeplink }
    },
    status,
    async cancel(ref) {
      const [, checkout] = parts(ref)
      if (checkout) {
        await call('POST', `/checkout/${encodeURIComponent(checkout)}/void`, {}).catch((error) => {
          // The guest may have agreed meanwhile: the answer is in the status.
          if (!(error instanceof GatewayRefused)) throw error
        })
      }
      return status(ref)
    },
    async refund({ ref, amountFils }) {
      const [id] = parts(ref)
      // Only captured money can be given back.
      await status(ref)
      const answer = (await call('POST', `/payments/simplified-refund/${encodeURIComponent(id)}`, {
        total_amount: money(amountFils),
        comment: 'Refund at the venue',
      })) as { refund_id?: string }
      if (!answer.refund_id) throw new GatewayUnreachable('Tamara did not say what became of the refund')
      return { state: 'done', ref: answer.refund_id }
    },
    // Tamara signs a token beside the notice but not the notice itself, so every payment is asked about instead.
    readCallback: () => null,
  }
}

const company: GatewayCompany = {
  id: 'tamara',
  name: { en: 'Tamara (pay later)', ar: 'تمارا (اشترِ الآن وادفع لاحقاً)' },
  kind: 'pay_later',
  asksPhone: true,
  fields: [
    {
      key: 'secretKey',
      label: { en: 'API token', ar: 'رمز الربط (API token)' },
      hint: { en: 'From your Tamara partners portal', ar: 'من بوابة شركاء تمارا' },
      secret: true,
      need: 'pay',
    },
  ],
  addresses: ADDRESSES,
  can: {
    hostedPage: true,
    refunds: 'full_and_part',
    repeatableRefunds: false,
    holdAndCapture: true,
    wallets: [],
    payByLink: true,
    news: 'polling',
    payLater: true,
  },
  confirmed: false,
  sources: [
    'https://github.com/Tamara-Technology/php-sdk (src/Tamara/Request, commit of 2026-10-05), read 2027-01-02',
    'https://github.com/Tamara-Technology/magento (addresses), read 2027-01-02',
  ],
  connect: (account, { send, now }) =>
    tamaraGateway(account.values.secretKey ?? '', addressOf({ addresses: ADDRESSES }, account), send, now),
}
export default company
