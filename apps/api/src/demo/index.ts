import { identityApi } from '@mubinflow/contracts'
import { addDays, daysBetween, localDate } from '@mubinflow/core'
import { buildApp } from '../app.ts'
import { allCompanyIds, markAsDemo } from '../modules/identity/index.ts'
import type { Config } from '../platform/config.ts'
import { Client } from '../platform/local-client.ts'
import { StaffDoor } from './attendance.ts'
import { holdBrunch } from './brunch.ts'
import { Crew } from './crew.ts'
import { openDeliveries } from './delivery.ts'
import { playDays } from './evenings.ts'
import { showExtras } from './extras.ts'
import { hearGuests, startLoyalty, welcomeGuests } from './guests.ts'
import { connectInbox, talkToGuests } from './inbox.ts'
import { helpTheKitchen } from './kitchen.ts'
import { takeFromLibrary } from './library.ts'
import { writeMenu } from './menu.ts'
import { holdTonight } from './nightlife.ts'
import { Office } from './office.ts'
import { openForPhones } from './phones.ts'
import { addPrinters } from './printers.ts'
import { withoutWaiting } from './quick.ts'
import { loseSomeSales, noteDecisions, writeUpTheWeek } from './reports.ts'
import { openConsole } from './seller.ts'
import { finishSetup } from './setup.ts'
import { StoreRoom } from './storeroom.ts'
import { buyingToday } from './supply.ts'
import { ATTENDANCE_DAYS, announce, hireTeam, planRota, setUpFloor, teamLife } from './team.ts'
import { Tills } from './till.ts'
import { at, DEMO_LOGIN, DemoVenue, StoryClock } from './venue.ts'

/**
 * Makes a restaurant that has been open for some weeks, for showing and for looking at filled screens. Everything goes
 * through the same endpoints the screens use, with a clock that moves through those weeks. Modules add to this.
 */
export async function seedDemo(
  config: Config,
  say: (text: string) => void,
  options: { days?: number; now?: Date; crowd?: number; attendanceDays?: number } = {},
): Promise<void> {
  const clock = new StoryClock()
  const app = await buildApp(
    {
      ...config,
      databaseUrl: withoutWaiting(config.databaseUrl),
      logLevel: config.logLevel === 'silent' ? 'silent' : 'error',
    },
    // The story runs the same few statements hundreds of thousands of times.
    { clock, prepareStatements: true },
  )
  try {
    await app.http.ready()
    if (await exists(app)) {
      say('The demo company is already there')
      return
    }
    const now = options.now ?? new Date()
    const today = localDate(now)
    const first = addDays(today, -(options.days ?? 60))
    clock.moveTo(at(first, '08:00'))
    const venue = await DemoVenue.open(app, clock)
    const dishes = await writeMenu(venue)
    await setUpFloor(venue)
    await openForPhones(venue)
    const team = await hireTeam(venue, today)
    await startLoyalty(venue, dishes)
    await connectInbox(venue)
    const guests = await welcomeGuests(venue)
    say(`Palm Kitchen opens on ${first}`)
    const crew = await Crew.open(venue, team)
    const calendar = { first, today, now, crowd: options.crowd ?? 1 }
    const house = { venue, crew, dishes, tills: new Tills(venue, crew) }
    const storeRoom = await StoreRoom.open(house, first, today)
    const office = await Office.open(house, first, today)
    // Planned before the days are played, so that attendance has a rota to be late against.
    await planRota(venue, team, today)
    const door = await StaffDoor.open(venue)
    const clocked = (day: string) =>
      daysBetween(day, today) < (options.attendanceDays ?? ATTENDANCE_DAYS)
        ? door.day(team.clockers, day)
        : []
    await playDays(
      house,
      guests,
      calendar,
      (day) => [...house.tills.plan(day), ...storeRoom.plan(day), ...office.plan(day), ...clocked(day)],
      say,
    )
    await announce(venue, team, door.read)
    await teamLife(venue, team, today, (person) => door.signedIn(person))
    await takeFromLibrary(venue)
    await hearGuests(venue, guests)
    await talkToGuests(venue, guests, today)
    await holdBrunch(venue)
    await openDeliveries(venue, today, now)
    await venue.settle()
    await writeUpTheWeek(venue, today)
    await loseSomeSales(venue, today, dishes)
    await noteDecisions(venue, today, dishes)
    // Before the clock goes back to now: what it set off is due a minute later.
    await venue.settle()
    // Only from here on, so that the weeks behind do not fill the print queue.
    await addPrinters(venue)
    await holdTonight(venue, now)
    await venue.settle()
    await finishSetup(venue)
    await buyingToday(venue, today)
    await helpTheKitchen(venue)
    await showExtras(venue, today)
    await venue.settle()
    const restaurant = await new Client(app).call(identityApi.login, { body: DEMO_LOGIN })
    if (restaurant.next !== 'done') throw new Error('Sign-in did not finish')
    const { company } = await new Client(app, { token: restaurant.token }).call(identityApi.me)
    // The seller's own books and its other made-up customers are demos too.
    const before = new Set(await allCompanyIds(app.services.db))
    await openConsole(app, clock, company.id)
    const added = (await allCompanyIds(app.services.db)).filter((id) => !before.has(id))
    await markAsDemo(app.services.db, [company.id, ...added])
    await venue.settle()
    say(`Ready. Sign in as ${DEMO_LOGIN.email} with the password "${DEMO_LOGIN.password}"`)
  } finally {
    await app.close()
  }
}

async function exists(app: Awaited<ReturnType<typeof buildApp>>): Promise<boolean> {
  return new Client(app).call(identityApi.login, { body: DEMO_LOGIN }).then(
    () => true,
    () => false,
  )
}
