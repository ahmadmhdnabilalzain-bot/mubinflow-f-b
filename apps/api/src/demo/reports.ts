import { catalogApi, insightsApi, reservationsApi } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { summarise } from '../modules/insights/index.ts'
import type { DemoDish } from './menu.ts'
import { at, type DemoVenue } from './venue.ts'

/** The rates the owner entered, and the summaries that closing time wrote over the last week. */
export async function writeUpTheWeek(venue: DemoVenue, today: string): Promise<void> {
  await venue.owner.call(insightsApi.saveFees, { body: { aggregatorBp: 2_500, cardBp: 180 } })
  // The story clock does not run the night jobs, so closing time is played here.
  for (let back = 7; back >= 1; back--) await venue.as(null, (ctx) => summarise(ctx, addDays(today, -back)))
  // The alerts those raise are handled like any other event.
  await venue.deliver()
}

/** Yesterday evening the favourite dish ran out for a while and one party gave up waiting, for the lost-sales screen. */
export async function loseSomeSales(venue: DemoVenue, today: string, dishes: DemoDish[]): Promise<void> {
  const { owner, clock } = venue
  const now = clock.now()
  const yesterday = addDays(today, -1)
  const mains = dishes.filter((d) => d.course === 'main')
  const favourite = mains.reduce((a, b) => (b.weight > a.weight ? b : a))
  const mark = (action: 'sold_out' | 'available') =>
    owner.call(catalogApi.setAvailability, { body: { itemId: favourite.id, action } })
  clock.moveTo(at(yesterday, '19:00'))
  await mark('sold_out')
  const party = await owner.call(reservationsApi.addToWaitlist, {
    body: { partySize: 5, name: 'Family of five', phone: '050 000 0150' },
  })
  clock.moveTo(at(yesterday, '19:35'))
  await owner.call(reservationsApi.setStatus, { params: { id: party.id }, body: { action: 'cancel' } })
  clock.moveTo(at(yesterday, '21:00'))
  await mark('available')
  await venue.deliver()
  clock.moveTo(now)
}
