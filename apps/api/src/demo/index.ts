import { identityApi } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { buildApp } from '../app.ts'
import type { Config } from '../platform/config.ts'
import { Client } from '../platform/local-client.ts'
import { playDays } from './evenings.ts'
import { hearGuests, startLoyalty, welcomeGuests } from './guests.ts'
import { connectInbox, talkToGuests } from './inbox.ts'
import { writeMenu } from './menu.ts'
import { hireTeam, planRota, setUpFloor } from './team.ts'
import { at, DEMO_LOGIN, DemoVenue, StoryClock } from './venue.ts'

/**
 * Makes a restaurant that has been open for some weeks, for showing and for looking at filled screens. Everything goes
 * through the same endpoints the screens use, with a clock that moves through those weeks. Modules add to this.
 */
export async function seedDemo(
  config: Config,
  say: (text: string) => void,
  options: { days?: number; now?: Date } = {},
): Promise<void> {
  const clock = new StoryClock()
  const app = await buildApp(
    { ...config, logLevel: config.logLevel === 'silent' ? 'silent' : 'error' },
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
    const tables = await setUpFloor(venue)
    const team = await hireTeam(venue, today)
    await startLoyalty(venue, dishes)
    await connectInbox(venue)
    const guests = await welcomeGuests(venue)
    say(`Palm Kitchen opens on ${first}`)
    await playDays(venue, { dishes, guests, team, tables }, { first, today, now }, say)
    await planRota(venue, team, today)
    await hearGuests(venue, guests)
    await talkToGuests(venue, guests, today)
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
