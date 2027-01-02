import { guestOrderingApi, guestsApi, ledgerApi, paymentsApi, taxApi } from '@mubinflow/contracts'
import { seedTables } from '../floor-fixture.ts'
import type { TestApp, TestCompany } from '../harness.ts'
import { type SeededMenu, seedMenu } from '../menu-fixture.ts'
import { giveTrn, useTestGateway } from '../payments-fixture.ts'
import type { Tally } from './day.ts'
import type { Random } from './random.ts'

/** A restaurant with everything that moves money switched on. */
export interface Venue {
  t: TestApp
  company: TestCompany
  menu: SeededMenu
  tables: string[]
  guestId: string
  accountId: string
  /** Filled while the day is played, so that a day that fails can still be told. */
  tally: Tally
}

export async function openVenue(t: TestApp, rng: Random): Promise<Venue> {
  // Every day starts on the same morning, whatever was played before it.
  t.clock.set('2027-01-01T06:00:00Z')
  // One venue may sell alcohol and may have a walk-out written against it.
  const company = await t.company({ alcoholLicensed: true, venueTypes: ['restaurant', 'lounge'] })
  await giveTrn(company)
  const menu = await seedMenu(t, company)
  const tables = await seedTables(t, company)
  await useTestGateway(company)
  const { todayCode: _, ...guests } = await company.owner.call(guestOrderingApi.getSettings)
  await company.owner.call(guestOrderingApi.saveSettings, {
    body: { ...guests, defaultMode: 'pay' } as never,
  })
  const feeBp = rng.pick([0, 700])
  await company.owner.call(taxApi.saveFeeSettings, {
    body: {
      validFrom: '2027-01-01',
      serviceChargeBp: rng.pick([0, 500, 1_000]),
      serviceChargeChannels: ['waiter', 'table_qr', 'counter'],
      municipalityFeeBp: feeBp,
      feeOnServiceCharge: feeBp ? rng.chance(0.5) : null,
      vatOnFee: feeBp ? true : null,
      priceBasis: rng.pick(['all_inclusive', 'vat_inclusive'] as const),
      acceptServiceChargeWarning: true,
    },
  })
  const till = (await company.owner.call(paymentsApi.till)).settings
  await company.owner.call(paymentsApi.saveTillSettings, {
    body: { ...till, coinFils: rng.pick([1, 25, 50, 100]) },
  })
  const guest = await company.owner.call(guestsApi.create, {
    body: { name: 'Layla', phones: ['0501234567'] },
  })
  const accountId = rng.id()
  await company.owner.call(ledgerApi.saveHouseAccount, {
    params: { id: accountId },
    body: { name: 'Creek Offices', limitFils: null, termsDays: 30 },
  })
  return {
    t,
    company,
    menu,
    tables: Object.values(tables).slice(0, 6),
    guestId: guest.id,
    accountId,
    tally: { shifts: [], money: [], log: [], cards: [] },
  }
}
