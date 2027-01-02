import { guestOrderingApi, identityApi } from '@mubinflow/contracts'
import type { DemoVenue } from './venue.ts'

/** Guests' phones: calling a waiter from the table, and an online shop with two delivery areas. */
export async function openForPhones(venue: DemoVenue): Promise<void> {
  // The colour of the restaurant on everything guests see.
  await venue.owner.call(identityApi.saveBrand, {
    params: { id: venue.brandId },
    body: { name: 'Palm Kitchen', nameAr: 'بالم كيتشن', color: '#9a4a1f' },
  })
  await venue.owner.call(guestOrderingApi.saveSettings, {
    body: { tableCheck: 'none', defaultMode: 'order', areaModes: {}, callWaiter: true },
  })
  await venue.owner.call(guestOrderingApi.saveShop, {
    body: {
      enabled: true,
      pickup: true,
      delivery: true,
      zones: [
        { name: 'Dubai Marina', nameAr: 'مرسى دبي', feeFils: 800, minOrderFils: 5_000 },
        { name: 'JBR', nameAr: 'جي بي آر', feeFils: 1_200, minOrderFils: 7_500 },
      ],
      leadMinutes: 40,
      openFrom: '11:00',
      openTo: '23:30',
      acceptFirst: false,
      onlinePayment: false,
      maxOrderFils: 100_000,
    },
  })
}
