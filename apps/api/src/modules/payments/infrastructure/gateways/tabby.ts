import {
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
 * Tabby, pay in parts. A checkout session is made, the guest agrees on Tabby's page, and the money is captured in
 * full when Tabby says it is authorised. Amounts are texts in dirhams. One address serves test and live: the key
 * decides. Never run against the real service.
 *
 * Not confirmed from a source:
 * - Which details of the buyer must be sent. We send the mobile number only.
 * - Whether Tabby must switch in-store payment on for a venue, and the location attachment its till module sends.
 */

const BASE = 'https://api.tabby.ai'

interface Payment {
  id?: string
  status?: string
  amount?: string
  currency?: string
  captures?: { amount?: string }[]
}
interface Session {
  id?: string
  status?: string
  payment?: { id?: string }
  configuration?: { available_products?: { installments?: { web_url?: string }[] } }
}

const money = (fils: number) => (fils / 100).toFixed(2)
const fils = (amount: string | undefined) => Math.round(Number(amount ?? 0) * 100)
const captured = (payment: Payment) => (payment.captures ?? []).reduce((sum, c) => sum + fils(c.amount), 0)

export function tabbyGateway(secretKey: string, merchantCode: string, send: Fetch): PaymentGateway {
  const call = async (method: 'GET' | 'POST', path: string, body?: unknown) =>
    await callGateway(send, `${BASE}${path}`, {
      method,
      headers: { authorization: `Bearer ${secretKey}`, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
  /** Our reference holds Tabby's payment and session: "payment~session". */
  const parts = (ref: string) => ref.split('~') as [string, string | undefined]
  const payment = async (id: string) =>
    (await call('GET', `/api/v2/payments/${encodeURIComponent(id)}`)) as Payment

  const status = async (ref: string): Promise<GatewayStatus> => {
    const [id] = parts(ref)
    let now = await payment(id)
    let state = (now.status ?? '').toUpperCase()
    // Authorised is not paid yet: the money is captured, once, however often this is asked.
    if (state === 'AUTHORIZED' && captured(now) < fils(now.amount)) {
      await call('POST', `/api/v2/payments/${encodeURIComponent(id)}/captures`, {
        amount: now.amount,
        reference_id: `${id}-capture`,
      })
      now = await payment(id)
      state = (now.status ?? '').toUpperCase()
    }
    const taken = captured(now)
    const currency = now.currency ? { currency: now.currency } : {}
    if (taken > 0 && (state === 'CLOSED' || state === 'AUTHORIZED')) {
      return { state: 'paid', amountFils: taken, ...currency }
    }
    const over = ['CLOSED', 'REJECTED', 'EXPIRED'].includes(state)
    return { state: over ? 'failed' : 'pending', amountFils: null, ...currency }
  }

  return {
    check: () => readNothing(() => payment('00000000-0000-0000-0000-000000000000')),
    async createPayment(input) {
      const total = money(input.amountFils)
      const session = (await call('POST', '/api/v2/checkout', {
        lang: input.language,
        merchant_code: merchantCode,
        merchant_urls: { success: input.successUrl, cancel: input.cancelUrl, failure: input.cancelUrl },
        payment: {
          amount: total,
          currency: 'AED',
          description: input.description,
          buyer: input.phone ? { phone: input.phone } : {},
          order: {
            reference_id: input.paymentId,
            items: [
              {
                title: input.description,
                quantity: 1,
                unit_price: total,
                reference_id: input.paymentId,
                category: 'Food and drink',
              },
            ],
          },
        },
      })) as Session
      const payUrl = session.configuration?.available_products?.installments?.[0]?.web_url
      if (session.status !== 'created' || !payUrl) {
        throw new GatewayRefused('Tabby does not offer this guest to pay in parts')
      }
      if (!session.id || !session.payment?.id) throw new GatewayUnreachable('Tabby gave no payment number')
      return { ref: `${session.payment.id}~${session.id}`, payUrl }
    },
    status,
    async cancel(ref) {
      const [, session] = parts(ref)
      if (session) {
        await call('POST', `/api/v2/checkout/${encodeURIComponent(session)}/cancel`, {}).catch((error) => {
          // The guest may have agreed meanwhile: the answer is in the status.
          if (!(error instanceof GatewayRefused)) throw error
        })
      }
      return status(ref)
    },
    async refund({ ref, refundId, amountFils }) {
      const [id] = parts(ref)
      // Only captured money can be given back: asking for the state captures what is still only authorised.
      await status(ref)
      await call('POST', `/api/v2/payments/${encodeURIComponent(id)}/refunds`, {
        amount: money(amountFils),
        reference_id: refundId,
        reason: 'Refund at the venue',
      })
      return { state: 'done', ref: refundId }
    },
    // Tabby's notices carry no signature, so none is read: every payment is asked about.
    readCallback: () => null,
  }
}

const company: GatewayCompany = {
  id: 'tabby',
  name: { en: 'Tabby (pay in parts)', ar: 'تابي (الدفع بالتقسيط)' },
  kind: 'pay_later',
  asksPhone: true,
  fields: [
    {
      key: 'secretKey',
      label: { en: 'Secret key', ar: 'المفتاح السري (Secret key)' },
      hint: {
        en: 'sk_test_ for testing, sk_ for real payments',
        ar: '‏sk_test_ للتجربة و sk_ للمدفوعات الفعلية',
      },
      secret: true,
      need: 'pay',
    },
    {
      key: 'merchantCode',
      label: { en: 'Merchant code', ar: 'رمز التاجر (Merchant code)' },
      hint: { en: 'As Tabby gave it to you for this account', ar: 'كما زوّدك به تابي لهذا الحساب' },
      secret: false,
      need: 'pay',
    },
  ],
  addresses: { test: BASE, live: BASE },
  can: {
    hostedPage: true,
    refunds: 'full_and_part',
    repeatableRefunds: true,
    holdAndCapture: true,
    wallets: [],
    payByLink: true,
    news: 'polling',
    payLater: true,
  },
  confirmed: false,
  sources: [
    'https://github.com/tabby-ai/odoo-pos (commit of 2026-12-04), read 2027-01-02',
    'https://github.com/tabby-ai/odoo (commit of 2026-12-29), read 2027-01-02',
  ],
  connect: ({ values }, { send }) => tabbyGateway(values.secretKey ?? '', values.merchantCode ?? '', send),
}
export default company
