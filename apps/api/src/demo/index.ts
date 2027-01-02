import { identityApi } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { buildApp } from '../app.ts'
import type { Config } from '../platform/config.ts'
import { Client } from '../platform/local-client.ts'
import { Crew } from './crew.ts'
import { playDays } from './evenings.ts'
import { hearGuests, startLoyalty, welcomeGuests } from './guests.ts'
import { connectInbox, talkToGuests } from './inbox.ts'
import { writeMenu } from './menu.ts'
import { Office } from './office.ts'
import { openForPhones } from './phones.ts'
import { openConsole } from './seller.ts'
import { StoreRoom } from './storeroom.ts'
import { hireTeam, planRota, setUpFloor } from './team.ts'
import { Tills } from './till.ts'
import { at, DEMO_LOGIN, DemoVenue, StoryClock } from './venue.ts'

/**
 * Makes a restaurant that has been open for some weeks, for showing and for looking at filled screens. Everything goes
 * through the same endpoints the screens use, with a clock that moves through those weeks. Modules add to this.
 */
export async function seedDemo(
  config: Config,
  say: (text: string) => void,
  options: { days?: number; now?: Date; crowd?: number } = {},
): Promise<void> {
  const clock = new StoryClock()
  const app = await buildApp(
    {
      ...config,
      databaseUrl: withoutWaiting(config.databaseUrl),
      logLevel: config.logLevel === 'silent' ? 'silent' : 'error',
    },
    { clock },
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
    await playDays(
      house,
      guests,
      calendar,
      (day) => [...house.tills.plan(day), ...storeRoom.plan(day), ...office.plan(day)],
      say,
    )
    await planRota(venue, team, today)
    await hearGuests(venue, guests)
    await talkToGuests(venue, guests, today)
    await venue.settle()
    const restaurant = await new Client(app).call(identityApi.login, { body: DEMO_LOGIN })
    if (restaurant.next !== 'done') throw new Error('Sign-in did not finish')
    const { company } = await new Client(app, { token: restaurant.token }).call(identityApi.me)
    await openConsole(app, clock, company.id)
    await venue.settle()
    say(`Ready. Sign in as ${DEMO_LOGIN.email} with the password "${DEMO_LOGIN.password}"`)
  } finally {
    await app.close()
  }
}

/** If the power fails half-way the demo is made again, so there is no need to wait for the disk at every step. */
function withoutWaiting(databaseUrl: string): string {
  const url = new URL(databaseUrl)
  url.searchParams.set('options', '-c synchronous_commit=off')
  return url.href
}

async function exists(app: Awaited<ReturnType<typeof buildApp>>): Promise<boolean> {
  return new Client(app).call(identityApi.login, { body: DEMO_LOGIN }).then(
    () => true,
    () => false,
  )
}
