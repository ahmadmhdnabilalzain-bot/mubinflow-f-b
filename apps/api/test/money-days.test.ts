import { afterAll, beforeAll, describe, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'
import { check } from './money-day/checks.ts'
import { playDays } from './money-day/day.ts'
import { random } from './money-day/random.ts'
import { openVenue } from './money-day/venue.ts'

/**
 * Random trading days, every figure of the money checked against every other. A failing day prints its seed and what
 * happened in it. MF_MONEY_SEEDS=5000:5200 plays other days.
 */

const [first, last] = (process.env.MF_MONEY_SEEDS ?? '1:20').split(':').map(Number) as [number, number]
const seeds = Array.from({ length: last - first + 1 }, (_, i) => first + i)

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('the money of a random day', () => {
  it.each(seeds)(
    'agrees everywhere, seed %i',
    async (seed) => {
      const rng = random(seed)
      const venue = await openVenue(t, rng)
      try {
        await check(venue, await playDays(venue, rng))
      } catch (error) {
        // biome-ignore lint/suspicious/noConsole: the seed and its day are how a failure is played again
        console.log(`seed ${seed}\n${venue.tally.log.join('\n')}`)
        throw error
      }
    },
    60_000,
  )
})
