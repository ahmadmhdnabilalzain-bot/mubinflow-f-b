import { createHmac } from 'node:crypto'
import { paidWith } from '../card.ts'
import {
  addressOf,
  BadSignature,
  callGateway,
  type Fetch,
  type GatewayAccount,
  type GatewayCompany,
  GatewayRefused,
  type GatewayStatus,
  GatewayUnreachable,
  type PaymentGateway,
} from '../gateway.ts'
import { sameSignature } from '../signature.ts'

/**
 * MyFatoorah's v2 API for an account registered in the UAE. Amounts are decimal dirhams. A payment is an invoice
 * with its own page (SendPayment with "LNK"); our reference for it is the invoice's id. Never run against the real
 * service.
 *
 * Callbacks: version 2 webhooks, signed as MyFatoorah's library checks them. They name no amount, so the company is
 * asked after a signature that is right.
 *
 * NOT confirmed from a source:
 * - The abilities declared in "can" for wallets and for holding money: none of the calls here uses them.
 * - The InvoiceStatus values "Canceled" and "Expired" as they come from GetPaymentStatus (the library derives
 *   "Expired" from the expiry date itself), and the TransactionStatus spellings for a payment still on its way.
 * - The written form of ExpiryDate and ExpiryTime. When it cannot be read, the invoice stays "pending".
 * - The form of InvoiceDisplayValue beyond "number, space, currency".
 * - That CallBackUrl keeps a query string of our own when MyFatoorah adds its own to it.
 * - Which HTTP status comes with "IsSuccess": false.
 * - Where the key and the webhook secret are shown in the portal.
 * MakeRefund has no idempotency and no confirmed way to look a refund up by our id: it is never sent twice.
 */

interface Transaction {
  TransactionStatus?: string
  PaymentId?: number | string
}

interface Data {
  CustomerReference?: string
  InvoiceId?: number | string
  InvoiceURL?: string
  InvoiceStatus?: string
  InvoiceValue?: number
  InvoiceDisplayValue?: string
  ExpiryDate?: string
  ExpiryTime?: string
  InvoiceTransactions?: Transaction[]
  RefundId?: number | string
}

/** The test system keeps Kuwait's clock, a live UAE account Dubai's. */
const offsetHours = (testMode: boolean) => (testMode ? 3 : 4)

function ranOut(data: Data, testMode: boolean, now: Date): boolean {
  const day = `${data.ExpiryDate ?? ''}`.split('T')[0]
  if (!day) return false
  const zone = `+0${offsetHours(testMode)}00`
  const end = Date.parse(`${day.replaceAll('-', '/')} ${data.ExpiryTime || '23:59:59'} ${zone}`)
  return Number.isFinite(end) && end < now.getTime()
}

/** "1,234.50 AED" as fils and currency. */
function shown(data: Data): Pick<GatewayStatus, 'amountFils' | 'currency'> {
  const found = /^\s*([\d,]+(?:\.\d+)?)\s+([A-Za-z]{2,3})\s*$/.exec(data.InvoiceDisplayValue ?? '')
  if (!found) return { amountFils: null }
  return {
    amountFils: Math.round(Number((found[1] as string).replaceAll(',', '')) * 100),
    currency: (found[2] as string).toUpperCase(),
  }
}

function statusOf(data: Data, testMode: boolean, now: Date): GatewayStatus {
  const onItsWay = (data.InvoiceTransactions ?? []).some((t) =>
    ['inprogress', 'authorize', 'succss', 'success'].includes((t.TransactionStatus ?? '').toLowerCase()),
  )
  const state =
    data.InvoiceStatus === 'Paid' || data.InvoiceStatus === 'DuplicatePayment'
      ? 'paid'
      : data.InvoiceStatus === 'Canceled' ||
          data.InvoiceStatus === 'Expired' ||
          (data.InvoiceStatus === 'Pending' && !onItsWay && ranOut(data, testMode, now))
        ? 'failed'
        : 'pending'
  return { state, ...shown(data), ...(data.CustomerReference ? { reference: data.CustomerReference } : {}) }
}

export function myFatoorahGateway(account: GatewayAccount, send: Fetch, now: Date): PaymentGateway {
  const { secretKey = '', webhookSecret = '' } = account.values
  const call = async (path: string, body: unknown): Promise<Data> => {
    const answer = await callGateway(send, `${addressOf(company, account)}/v2/${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${secretKey}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    // A refusal can come in a good answer.
    if (answer?.IsSuccess === false) throw new GatewayRefused('MyFatoorah refused the request')
    if (answer?.IsSuccess !== true) throw new GatewayUnreachable('MyFatoorah answered something unexpected')
    return (answer.Data ?? {}) as Data
  }
  /** Only the v3 answer names the card. Not getting it leaves a paid invoice paid. */
  const withCard = async (answer: GatewayStatus, data: Data): Promise<GatewayStatus> => {
    const id = (data.InvoiceTransactions ?? []).find((t) =>
      ['succss', 'success'].includes((t.TransactionStatus ?? '').toLowerCase()),
    )?.PaymentId
    if (answer.state !== 'paid' || !id) return answer
    try {
      const details = (await callGateway(
        send,
        `${addressOf(company, account)}/v3/payments/${encodeURIComponent(id)}`,
        { method: 'GET', headers: { authorization: `Bearer ${secretKey}` } },
      )) as { Data?: { Transaction?: { Card?: { Brand?: string; IssuerCountry?: string } } } } | null
      const card = details?.Data?.Transaction?.Card
      return paidWith(answer, card?.Brand, card?.IssuerCountry)
    } catch (error) {
      if (!(error instanceof GatewayRefused || error instanceof GatewayUnreachable)) throw error
      return answer
    }
  }
  const status = async (ref: string) => {
    const data = await call('GetPaymentStatus', { Key: ref, KeyType: 'InvoiceId' })
    return withCard(statusOf(data, account.testMode, now), data)
  }

  return {
    async check() {
      await call('InitiatePayment', { InvoiceAmount: 1, CurrencyIso: 'AED' })
    },
    async createPayment(input) {
      const local = new Date(input.expiresAt.getTime() + offsetHours(account.testMode) * 3_600_000)
      const created = await call('SendPayment', {
        NotificationOption: 'LNK',
        CustomerName: 'Guest',
        InvoiceValue: input.amountFils / 100,
        DisplayCurrencyIso: 'AED',
        CallBackUrl: input.successUrl,
        ErrorUrl: input.cancelUrl,
        Language: input.language,
        CustomerReference: input.paymentId,
        ExpiryDate: local.toISOString().slice(0, 19),
      })
      if (!created.InvoiceId || !created.InvoiceURL) {
        throw new GatewayUnreachable('MyFatoorah did not give a payment page')
      }
      return { ref: String(created.InvoiceId), payUrl: created.InvoiceURL }
    },
    status,
    // No confirmed call cancels an invoice: it runs out by itself at its expiry date.
    cancel: status,
    async refund({ ref, refundId, amountFils }) {
      const answer = await call('MakeRefund', {
        Key: ref,
        KeyType: 'InvoiceId',
        RefundChargeOnCustomer: false,
        ServiceChargeOnCustomer: false,
        Amount: amountFils / 100,
        CurrencyIso: 'AED',
        Comment: refundId,
      })
      if (!answer.RefundId) throw new GatewayUnreachable('MyFatoorah did not name the refund')
      return { state: 'done', ref: String(answer.RefundId) }
    },
    readCallback({ rawBody, headers }) {
      const signature = headers['myfatoorah-signature']
      if (!webhookSecret || typeof signature !== 'string') throw new BadSignature()
      const message = JSON.parse(rawBody) as {
        Event?: { Code?: number }
        Data?: {
          Invoice?: { Id?: unknown; Status?: unknown; ExternalIdentifier?: unknown }
          Transaction?: { Status?: unknown; PaymentId?: unknown }
        }
      } | null
      // 1 is a payment. Refunds, deposits and the rest are of no interest.
      if (message?.Event?.Code !== 1) return null
      const invoice = message.Data?.Invoice
      const transaction = message.Data?.Transaction
      const signed = [
        ['Invoice.Id', invoice?.Id],
        ['Invoice.Status', invoice?.Status],
        ['Transaction.Status', transaction?.Status],
        ['Transaction.PaymentId', transaction?.PaymentId],
        ['Invoice.ExternalIdentifier', invoice?.ExternalIdentifier],
      ]
        .map(([name, value]) => `${name}=${value ?? ''}`)
        .join(',')
      const expected = createHmac('sha256', webhookSecret).update(signed).digest('base64')
      if (!sameSignature(signature, expected)) throw new BadSignature()
      return invoice?.Id ? { ref: String(invoice.Id), askAgain: true } : null
    },
  }
}

const company: GatewayCompany = {
  id: 'myfatoorah',
  name: { en: 'MyFatoorah', ar: 'ماي فاتورة' },
  kind: 'card',
  fields: [
    {
      key: 'secretKey',
      label: { en: 'API key (token)', ar: 'مفتاح الربط (API Key)' },
      hint: {
        en: 'MyFatoorah portal of your UAE account: Integration Settings, API Key',
        ar: 'بوابة ماي فاتورة لحسابك في الإمارات: Integration Settings ثم API Key',
      },
      secret: true,
      need: 'pay',
    },
    {
      key: 'webhookSecret',
      label: { en: 'Webhook secret key', ar: 'المفتاح السري للإشعارات' },
      hint: {
        en: 'Integration Settings, Webhook Settings: choose version 2, add our address, turn on the secret key',
        ar: 'Integration Settings ثم Webhook Settings: اختر الإصدار 2 وأضف عنواننا وفعّل المفتاح السري',
      },
      secret: true,
      need: 'callback',
    },
  ],
  addresses: { test: 'https://apitest.myfatoorah.com', live: 'https://api-ae.myfatoorah.com' },
  can: {
    hostedPage: true,
    refunds: 'full_and_part',
    repeatableRefunds: false,
    holdAndCapture: false,
    wallets: ['apple_pay', 'google_pay'],
    payByLink: true,
    news: 'webhook',
    webhookByHand: true,
    payLater: false,
  },
  confirmed: false,
  sources: [
    'Packagist myfatoorah/library 2.2, https://dev.azure.com/myfatoorahsc/Public-Repo/_git/Library at fb62eae (addresses, SendPayment, GetPaymentStatus, MakeRefund, webhook signature), read 2027-01-02',
    'https://dev.azure.com/myfatoorahsc/Public-Repo/_git/Magento2-Gateway (request and refund fields), read 2027-01-02',
    'GET /v3/payments/{paymentId}: Library src/V3/MyFatoorahPayments.php at dev.azure.com/myfatoorahsc, seen 2027-01-02',
    'its Data.Transaction.Card.Brand and .IssuerCountry: docs.myfatoorah.com/docs/get-payment-details, search excerpts, seen 2027-01-02',
  ],
  connect: (account, { send, now }) => myFatoorahGateway(account, send, now),
}
export default company
