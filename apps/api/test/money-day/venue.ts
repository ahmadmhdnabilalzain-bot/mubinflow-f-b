import { guestOrderingApi, guestsApi, ledgerApi, type Order, paymentsApi, taxApi } from '@mubinflow/contracts'
import { seedTables } from '../floor-fixture.ts'
import type { Client, TestApp, TestCompany } from '../harness.ts'
import { type SeededMenu, seedMenu } from '../menu-fixture.ts'
import { giveTrn, useTestGateway } from '../payments-fixture.ts'
import type { Tally } from './day.ts'
import { furnishOffice, type Office } from './office.ts'
import type { Random } from './random.ts'

/** A restaurant with everything that moves money switched on. */
export interface Venue {
  /** The server that runs the branch. */
  t: TestApp
  /** Its owner there. With a server in the venue, \`company.owner\` is the same person in the cloud. */
  till: Client
  clock: { set(iso: string): void; advance(by: { minutes: number }): void }
  /** Waits until every event is handled, and with two servers until they are in step. */
  settle(): Promise<void>
  /** Runs what is due by the clock, as the night does. */
  night(): Promise<void>
  /** Guests pay from their phones on the server they can reach. Only one server: not played on two. */
  guests: boolean
  company: TestCompany
  /** The line to the cloud, where there is one to cut. */
  line?: { down(): Promise<void>; up(): Promise<void> }
  menu: SeededMenu
  office: Office
  tables: string[]
  guestId: string
  accountId: string
  /** Filled while the day is played, so that a day that fails can still be told. */
  tally: Tally
  /** More that can happen in the day, each with how often it does. */
  extra?: (day: DayTools) => [number, () => Promise<void>][]
}

/** What more moves of a day work with: the same notebook, orders and bills as the day itself. */
export interface DayTools {
  record(method: string, amountFils: number, tipFils?: number): void
  note(text: string): void
  order(): Promise<Order>
  tip(): number
  /** Pays off whatever is still open of a check, as the till does. */
  settle(checkId: string): Promise<void>
  invoices: string[]
}

/** One may sell alcohol and may have a walk-out written against it. */
export const VENUE = { alcoholLicensed: true, venueTypes: ['restaurant' as const, 'lounge' as const] }

export async function openVenue(t: TestApp, rng: Random): Promise<Venue> {
  // Every day starts on the same morning, whatever was played before it.
  t.clock.set('2027-01-01T06:00:00Z')
  const company = await t.company(VENUE)
  const menu = await seedMenu(t, company)
  const set = await furnish(t, company, menu, rng)
  return {
    t,
    till: company.owner,
    clock: t.clock,
    settle: () => t.drainEvents(),
    night: async () => {
      await t.app.worker.runDueSchedules()
    },
    guests: true,
    company,
    menu,
    ...set,
  }
}

/** Switches on everything that moves money, in a company that has its menu. */
export async function furnish(t: TestApp, company: TestCompany, menu: SeededMenu, rng: Random) {
  await giveTrn(company)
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
  const office = await furnishOffice(t, company, menu, rng)
  return {
    office,
    tables: Object.values(tables).slice(0, 6),
    guestId: guest.id,
    accountId,
    tally: {
      shifts: [],
      money: [],
      log: [],
      cards: [],
      bought: { netFils: 0, vatFils: 0 },
      payrollTipsFils: 0,
    } as Tally,
  }
}
