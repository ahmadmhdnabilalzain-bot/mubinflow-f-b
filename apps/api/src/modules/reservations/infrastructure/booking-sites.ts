import type { Connector } from '../../../platform/connectors/connector.ts'

/**
 * Booking sites that have an interface of their own. Other sites connect through this product's signed channel
 * (domain/channel-signature.ts).
 */
export const bookingSites: readonly (Connector & { partnerOnly?: boolean })[] = [
  {
    id: 'reserve_with_google',
    name: { en: 'Reserve with Google', ar: 'الحجز عبر Google' },
    fields: [],
    abilities: [],
    confirmed: false,
    partnerOnly: true,
    note: {
      en: 'Google takes bookings only through partners it has approved (Actions Center). The maker of this system has to be approved first: there is nothing for a restaurant to fill in yet.',
      ar: 'لا تقبل Google الحجوزات إلا عبر شركاء معتمدين لديها (Actions Center). يجب أن يُعتمد مزوّد هذا النظام أولاً، وليس على المطعم تعبئة أي شيء حالياً.',
    },
    sources: [
      'Google Actions Center: partner approval and contracts with merchants; seen as search summaries 2027-01-02',
    ],
  },
]
