import { insightsApi } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { summarise } from '../modules/insights/index.ts'
import type { DemoVenue } from './venue.ts'

/** The rates the owner entered, and the summaries that closing time wrote over the last week. */
export async function writeUpTheWeek(venue: DemoVenue, today: string): Promise<void> {
  await venue.owner.call(insightsApi.saveFees, { body: { aggregatorBp: 2_500, cardBp: 180 } })
  // The story clock does not run the night jobs, so closing time is played here.
  for (let back = 7; back >= 1; back--) await venue.as(null, (ctx) => summarise(ctx, addDays(today, -back)))
  // The alerts those raise are handled like any other event.
  await venue.deliver()
}
