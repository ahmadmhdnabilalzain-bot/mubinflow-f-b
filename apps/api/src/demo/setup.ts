import { CHECK_KEYS, setupApi } from '@mubinflow/contracts'
import type { DemoVenue } from './venue.ts'

/**
 * The restaurant went through the setup guide, brought a few suppliers in from a file and ran beside its old till for
 * its last days, which agree but for one order somebody forgot to put into the new system.
 */
export async function finishSetup(venue: DemoVenue): Promise<void> {
  const owner = venue.owner
  await owner.call(setupApi.runImport, {
    body: {
      kind: 'suppliers',
      apply: true,
      fileName: 'suppliers-from-old-system.xlsx',
      rows: [
        { name: 'Al Noor Packaging', contactName: 'Faisal', phone: '04 555 0142', termsDays: '30' },
        { name: 'Marina Ice', phone: '050 555 0177', termsDays: '7' },
      ],
    },
  })
  const days = await owner.call(setupApi.oldTill)
  for (const [index, day] of days
    .filter((d) => d.newFils > 0)
    .slice(0, 5)
    .entries()) {
    await owner.call(setupApi.saveOldTill, {
      params: { day: day.businessDay },
      body: { amountFils: day.newFils + (index === 2 ? 6_500 : 0) },
    })
  }
  await owner.call(setupApi.markStep, { params: { key: 'charges' }, body: { mark: 'done' } })
  await owner.call(setupApi.markStep, { params: { key: 'practice' }, body: { mark: 'done' } })
  for (const key of CHECK_KEYS) {
    await owner.call(setupApi.markCheck, { params: { key }, body: { done: true } })
  }
  await owner.call(setupApi.goLive)
}
