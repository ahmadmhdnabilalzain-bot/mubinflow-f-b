import { catalogApi, insightsApi, reservationsApi } from '@mubinflow/contracts'
import { addDays, newId } from '@mubinflow/core'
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

/** What the owner noted: matches in town, a change to judge, what the neighbours ask and one price to try. */
export async function noteDecisions(venue: DemoVenue, today: string, dishes: DemoDish[]): Promise<void> {
  const { owner } = venue
  const event = (title: string, kind: 'match' | 'concert' | 'school_holiday', from: string, to = from) =>
    owner.call(insightsApi.saveTownEvent, {
      params: { id: newId() },
      body: { title, kind, from, to, branchId: null },
    })
  // The same weekday, three and one weeks back and next week.
  for (const back of [21, 7]) await event('City derby', 'match', addDays(today, -back))
  await event('City derby', 'match', addDays(today, 7))
  await event('Spring break', 'school_holiday', addDays(today, 14), addDays(today, 27))
  await owner.call(insightsApi.noteChange, {
    params: { id: newId() },
    body: { kind: 'hours', title: 'Open from 8 instead of 10', day: addDays(today, -35), branchId: null },
  })
  const [main, second] = dishes.filter((d) => d.course === 'main')
  const menu = await owner.call(catalogApi.listItems)
  for (const [dish, places] of [
    [
      main,
      [
        ['Napoli Corner', -400],
        ['Harbour Grill', 700],
      ],
    ],
    [second, [['Napoli Corner', -900]]],
  ] as const) {
    const price = menu.find((i) => i.id === dish?.id)?.priceFils
    if (!dish || !price) continue
    for (const [place, over] of places) {
      await owner.call(insightsApi.noteNeighbourPrice, {
        params: { id: newId() },
        body: {
          branchId: owner.branchId as string,
          itemId: dish.id,
          place,
          priceFils: price + over,
          seenOn: addDays(today, -6),
        },
      })
    }
  }
  await venue.deliver()
}
