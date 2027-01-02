import { addressOf, type GatewayCompany, GatewayRefused } from '../gateway.ts'
import { nGeniusClient, nGeniusGateway } from './network_international.ts'

/**
 * Aani, the UAE's instant payment, through Network International: Al Etihad Payments gives merchants no interface of
 * their own. An N-Genius order is made and a request to pay is sent to the guest's mobile number, which they approve
 * in their bank's app. The order says when it is paid, as for a card.
 *
 * Not confirmed from a source:
 * - That a server may call "payment:aani": the call is read from Network's phone SDK, which sends payerIp as well.
 *   We have no address of the guest to send.
 * - Refunds of an Aani payment through the N-Genius API.
 * - A code to scan instead of a request to a number: Network's SDK release notes mention one, its server call was
 *   not found.
 */

const ADDRESSES = {
  test: 'https://api-gateway.sandbox.ngenius-payments.com',
  live: 'https://api-gateway.ngenius-payments.com',
}

interface Started {
  reference?: string
  _embedded?: { payment?: { _links?: Record<string, { href?: string } | undefined> }[] }
}

const company: GatewayCompany = {
  id: 'aani',
  name: { en: 'Aani (through Network International)', ar: 'آني (عبر نتورك إنترناشيونال)' },
  kind: 'bank',
  asksPhone: true,
  fields: [
    {
      key: 'secretKey',
      label: { en: 'N-Genius service account API key', ar: 'مفتاح API لحساب الخدمة في N-Genius' },
      hint: {
        en: 'Network International must first switch Aani on for your outlet',
        ar: 'يجب أن تفعّل نتورك إنترناشيونال خدمة آني لمنفذك أولاً',
      },
      secret: true,
      need: 'pay',
    },
    {
      key: 'outletRef',
      label: { en: 'Outlet reference', ar: 'الرقم المرجعي للمنفذ (Outlet reference)' },
      secret: false,
      need: 'pay',
    },
  ],
  addresses: ADDRESSES,
  can: {
    hostedPage: false,
    refunds: 'full_and_part',
    repeatableRefunds: false,
    holdAndCapture: false,
    wallets: [],
    payByLink: false,
    news: 'polling',
    payLater: false,
  },
  confirmed: false,
  sources: [
    'https://github.com/network-international/payment-sdk-android (AANI, payment:aani), read 2027-01-02',
    'https://github.com/network-international/ngenius-woocommerce-plugin (orders), read 2027-01-02',
  ],
  connect(account, { send }) {
    const base = addressOf({ addresses: ADDRESSES }, account)
    const { secretKey = '', outletRef = '' } = account.values
    const call = nGeniusClient(secretKey, base, send)
    return {
      ...nGeniusGateway(secretKey, outletRef, base, send),
      async createPayment(input) {
        if (!input.phone) throw new GatewayRefused('Aani needs the mobile number of the guest')
        const order = (await call(
          'POST',
          `${base}/transactions/outlets/${encodeURIComponent(outletRef)}/orders`,
          {
            action: 'SALE',
            amount: { currencyCode: 'AED', value: input.amountFils },
            merchantOrderReference: input.paymentId,
          },
        )) as Started
        const link = order._embedded?.payment?.[0]?._links?.['payment:aani']?.href
        if (!order.reference || !link) {
          throw new GatewayRefused('Aani is not switched on for this outlet')
        }
        const request = (await call('POST', link, {
          aliasType: 'MOBILE_NUMBER',
          mobileNumber: { countryCode: '+971', number: input.phone.replace(/^\+971/, '') },
          source: 'MOBILE_APP',
          backLink: input.returnUrl,
        })) as { aani?: { deepLinkUrl?: string } }
        // The bank app's own link where there is one; otherwise our page, which waits for the answer.
        return { ref: order.reference, payUrl: request.aani?.deepLinkUrl ?? input.successUrl }
      },
    }
  },
}
export default company
