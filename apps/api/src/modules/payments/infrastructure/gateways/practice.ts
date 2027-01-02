import type { GatewayCompany } from '../gateway.ts'
import { testGateway } from '../test-gateway.ts'

export const testPayPath = (ref: string) => `/api/payments/test-pay/${ref}`

/** The practice company lets anybody "pay" without money, so a live system never offers it. */
const company: GatewayCompany = {
  id: 'test',
  name: { en: 'Practice (no real money)', ar: 'تجريبي (بدون أموال حقيقية)' },
  kind: 'card',
  fields: [
    {
      key: 'webhookSecret',
      label: { en: 'Signing secret', ar: 'مفتاح التوقيع' },
      secret: true,
      need: 'pay',
      generated: true,
    },
  ],
  addresses: { test: '', live: '' },
  can: {
    hostedPage: true,
    refunds: 'full_and_part',
    repeatableRefunds: true,
    holdAndCapture: false,
    wallets: [],
    payByLink: true,
    news: 'webhook',
    payLater: false,
  },
  confirmed: true,
  sources: ['Built in'],
  practice: true,
  connect({ values }, { ctx, guestUrl }) {
    if (!ctx) throw new Error('The practice company needs the database')
    return testGateway(ctx, (ref) => `${guestUrl}${testPayPath(ref)}`, values.webhookSecret)
  },
}
export default company
