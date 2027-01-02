import { createHmac } from 'node:crypto'
import { jsonCallback, network, type Standin, type StandinAnswer, type StandinRequest } from './kit.ts'

const values = { secretKey: 'myfatoorah-token-standin', webhookSecret: 'myfatoorah-hook-standin' }

interface Invoice {
  id: number
  reference: string
  amount: number
  status: 'Pending' | 'Paid'
  expiry: string
  transaction?: 'Succss' | 'Failed'
  refunded: number
}

const ok = (Data: unknown): StandinAnswer => ({ body: { IsSuccess: true, Message: '', Data } })
/** The shape of an error is the library's. assumed: the HTTP status 400 that goes with it. */
const refuse = (Name: string): StandinAnswer => ({
  status: 400,
  body: { IsSuccess: false, Message: 'Invalid data', ValidationErrors: [{ Name, Error: '' }], Data: null },
})
const no = refuse('Key')

/** assumed: AED has two decimals (ISO 4217), and MyFatoorah refuses more. Null: refused. */
const filsOf = (amount: unknown): number | null =>
  typeof amount === 'number' && amount > 0 && /^\d+(\.\d{1,2})?$/.test(String(amount))
    ? Math.round(amount * 100)
    : null

const standin: Standin = {
  values,
  open() {
    const invoices = new Map<string, Invoice>()
    const handle = ({ method, url, headers, body }: StandinRequest): StandinAnswer => {
      if (headers.authorization !== `Bearer ${values.secretKey}`) return { status: 401, body: '' }
      if (method === 'GET' && url.pathname.startsWith('/v3/payments/')) {
        const paid = invoices.get(url.pathname.split('/').at(-1)?.replace('0707', '') ?? '')
        if (paid?.status !== 'Paid') return no
        return ok({ Transaction: { Card: { Brand: 'Visa', IssuerCountry: 'ARE' } } })
      }
      if (method !== 'POST') return { status: 404, body: '' }
      const input = JSON.parse(body) as Record<string, unknown>
      if (url.pathname === '/v2/InitiatePayment') return ok({ PaymentMethods: [] })
      if (url.pathname === '/v2/SendPayment') {
        // Required: CustomerName and an InvoiceValue above zero (docs), one of four NotificationOptions (library).
        if (!input.CustomerName) return refuse('CustomerName')
        if (!['LNK', 'SMS', 'EML', 'ALL'].includes(String(input.NotificationOption))) {
          return refuse('NotificationOption')
        }
        // assumed: this UAE account is only ever asked for dirhams.
        if (input.DisplayCurrencyIso !== 'AED') return refuse('DisplayCurrencyIso')
        const fils = filsOf(input.InvoiceValue)
        if (fils === null) return refuse('InvoiceValue')
        const invoice: Invoice = {
          id: 5000 + invoices.size,
          reference: String(input.CustomerReference),
          amount: fils,
          status: 'Pending',
          expiry: String(input.ExpiryDate),
          refunded: 0,
        }
        invoices.set(String(invoice.id), invoice)
        return ok({ InvoiceId: invoice.id, InvoiceURL: `https://demo.myfatoorah.com/pay/${invoice.id}` })
      }
      const invoice = invoices.get(String(input.Key))
      // The library also takes "PaymentId" here; this stand-in only knows invoices by their id.
      if (!invoice || input.KeyType !== 'InvoiceId') return no
      if (url.pathname === '/v2/GetPaymentStatus') {
        const [day, time] = invoice.expiry.split('T')
        return ok({
          InvoiceId: invoice.id,
          InvoiceStatus: invoice.status,
          CustomerReference: invoice.reference,
          InvoiceValue: invoice.amount / 100,
          InvoiceDisplayValue: `${(invoice.amount / 100).toFixed(2)} AED`,
          ExpiryDate: day,
          ExpiryTime: time,
          InvoiceTransactions: invoice.transaction
            ? [{ TransactionStatus: invoice.transaction, PaymentId: `0707${invoice.id}` }]
            : [],
        })
      }
      if (url.pathname === '/v2/MakeRefund') {
        const fils = filsOf(input.Amount)
        if (fils === null) return refuse('Amount')
        // assumed: refunds are asked for in dirhams.
        if (input.CurrencyIso !== 'AED') return refuse('CurrencyIso')
        // No more than is left to give back (docs, Refunds). A repeat pays again: there is no idempotency key.
        if (invoice.status !== 'Paid' || invoice.refunded + fils > invoice.amount) return refuse('Amount')
        invoice.refunded += fils
        return ok({ RefundId: 900 + invoice.refunded, RefundReference: '2027000001' })
      }
      return { status: 404, body: '' }
    }
    const { send, requests } = network(handle)
    const get = (ref: string) => invoices.get(ref) as Invoice
    return {
      send,
      requests,
      askedFils: (ref) => invoices.get(ref)?.amount ?? null,
      pay: (ref) => Object.assign(get(ref), { status: 'Paid', transaction: 'Succss' }),
      // The card was refused and the invoice's time has passed.
      decline: (ref) => Object.assign(get(ref), { transaction: 'Failed', expiry: '2026-12-31T09:00:00' }),
      callback(ref) {
        const invoice = get(ref)
        const paid = invoice.status === 'Paid'
        const data = {
          Invoice: {
            Id: invoice.id,
            Status: paid ? 'PAID' : 'PENDING',
            ExternalIdentifier: invoice.reference,
          },
          Transaction: { Status: paid ? 'SUCCESS' : 'FAILED', PaymentId: `0707${invoice.id}` },
        }
        const signed = [
          `Invoice.Id=${data.Invoice.Id}`,
          `Invoice.Status=${data.Invoice.Status}`,
          `Transaction.Status=${data.Transaction.Status}`,
          `Transaction.PaymentId=${data.Transaction.PaymentId}`,
          `Invoice.ExternalIdentifier=${data.Invoice.ExternalIdentifier}`,
        ].join(',')
        return jsonCallback(
          { Event: { Code: 1, Name: 'PAYMENT_STATUS_CHANGED' }, Data: data },
          {
            'myfatoorah-webhook-version': 'v2',
            'myfatoorah-signature': createHmac('sha256', values.webhookSecret)
              .update(signed)
              .digest('base64'),
          },
        )
      },
      refundedFils: (ref) => invoices.get(ref)?.refunded ?? 0,
    }
  },
}
export default standin
