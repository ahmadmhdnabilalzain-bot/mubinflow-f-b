import { customersApi, operatorAuthApi, operatorStaffApi } from '@mubinflow/contracts'
import { addDays, localDate, newId } from '@mubinflow/core'
import type { App } from '../app.ts'
import { createFirstOwner } from '../modules/operator/index.ts'
import { totpCode } from '../platform/crypto.ts'
import { Client } from '../platform/local-client.ts'
import { DEMO_LOGIN, type StoryClock } from './venue.ts'

export const DEMO_SELLER = { email: 'seller@example.com', password: 'demo seller password' }

/** The seller of the system, with the demo restaurant and a few others as customers. */
export async function openConsole(app: App, clock: StoryClock, restaurantId: string): Promise<void> {
  await createFirstOwner(app.services, { ...DEMO_SELLER, name: 'Mariam' })
  const anonymous = new Client(app)
  const first = await anonymous.call(operatorAuthApi.operatorLogin, { body: DEMO_SELLER })
  if (first.next !== 'enrol') throw new Error('The demo seller signed in before')
  const session = await anonymous.call(operatorAuthApi.operatorEnrol, {
    body: { ...DEMO_SELLER, secret: first.secret, code: totpCode(first.secret, clock.now()) },
  })
  const seller = new Client(app, { token: session.token })

  await seller.call(customersApi.saveSellerBusiness, {
    body: {
      companyName: 'MubinFlow',
      legalName: 'MubinFlow Systems LLC',
      trn: '100123456700003',
      address: 'Office 12, Business Bay, Dubai',
      emirate: 'DXB',
      trialDays: 30,
      pausePercent: 25,
      supportPhone: '+971 4 000 0000',
      supportEmail: 'help@example.com',
      supportHours: '08:00 – 02:00',
      supportUrgentHours: 2,
      supportNormalHours: 24,
      uptimeTargetPercent: 99.5,
    },
  })
  const today = localDate(clock.now())
  await seller.call(customersApi.setCustomerPlan, {
    params: { id: restaurantId },
    body: { plan: 'complete', addons: ['nightlife', 'hotel', 'catering', 'bakery', 'counter', 'groups'] },
  })
  await seller.call(customersApi.billCustomer, { params: { id: restaurantId } })

  const others = [
    {
      companyName: 'Harbour Grill',
      branchName: 'Corniche',
      emirate: 'AUH',
      venueType: 'restaurant',
      free: 3,
    },
    { companyName: 'Qahwa Corner', branchName: 'Al Majaz', emirate: 'SHJ', venueType: 'cafe', free: 22 },
  ] as const
  for (const [i, { free, ...about }] of others.entries()) {
    const { id } = await seller.call(customersApi.createCustomer, {
      body: {
        ...about,
        ownerName: i ? 'Salma' : 'Omar',
        email: `customer${i + 1}@example.com`,
        password: DEMO_LOGIN.password,
        language: 'en',
      },
    })
    await seller.call(customersApi.setCustomerTrial, {
      params: { id },
      body: { endsOn: addDays(today, free) },
    })
  }
  const tomorrow = addDays(today, 2)
  await seller.call(customersApi.saveNotice, {
    params: { id: newId(clock.now().getTime()) },
    body: {
      kind: 'maintenance',
      titleEn: 'Planned work',
      titleAr: 'أعمال مجدولة',
      bodyEn: 'The service may pause for a few minutes early in the morning.',
      bodyAr: 'قد تتوقف الخدمة لدقائق في الصباح الباكر.',
      startsAt: `${tomorrow}T01:00:00Z`,
      endsAt: `${tomorrow}T02:00:00Z`,
    },
  })
  // Two-step sign-in is set up again by whoever looks at the demo.
  await seller.call(operatorStaffApi.updateStaff, {
    params: { id: (await seller.call(operatorStaffApi.operatorMe)).id },
    body: { name: 'Mariam', email: DEMO_SELLER.email, role: 'owner', resetTwoStep: true },
  })
}
