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
const no: StandinAnswer = { status: 400, body: { IsSuccess: false, Message: 'Invalid data', Data: null } }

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
        if (!input.CustomerName || !input.NotificationOption || input.DisplayCurrencyIso !== 'AED') return no
        const invoice: Invoice = {
          id: 5000 + invoices.size,
          reference: String(input.CustomerReference),
          amount: Math.round(Number(input.InvoiceValue) * 100),
          status: 'Pending',
          expiry: String(input.ExpiryDate),
          refunded: 0,
        }
        invoices.set(String(invoice.id), invoice)
        return ok({ InvoiceId: invoice.id, InvoiceURL: `https://demo.myfatoorah.com/pay/${invoice.id}` })
      }
      const invoice = invoices.get(String(input.Key))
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
        const fils = Math.round(Number(input.Amount) * 100)
        if (invoice.status !== 'Paid' || invoice.refunded + fils > invoice.amount) return no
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
