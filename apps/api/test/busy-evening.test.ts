import { paymentsApi } from '@mubinflow/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'
import { check } from './money-day/checks.ts'
import { playDays } from './money-day/day.ts'
import { busyEvening } from './money-day/evening.ts'
import { payLaterWorld } from './money-day/online.ts'
import { random } from './money-day/random.ts'
import { openVenue } from './money-day/venue.ts'

/**
 * A busy evening at the till with every way of paying mixed, over a network that drops at random: till, payments,
 * drawer and books must agree to the fils at the end. A failing evening prints its seed and what happened.
 * MF_EVENING_SEEDS=100:120 plays others.
 */

const [first, last] = (process.env.MF_EVENING_SEEDS ?? '1:4').split(':').map(Number) as [number, number]
const seeds = Array.from({ length: last - first + 1 }, (_, i) => first + i)

describe('a busy evening with a bad network', () => {
  let t: TestApp
  /** What was lost in all the evenings together. */
  const lost = new Set<string>()
  // An app to each evening: they are played on the same dates, and would share its limits on public addresses.
  let world: ReturnType<typeof payLaterWorld>
  beforeEach(async () => {
    t = await createTestApp()
    world = payLaterWorld()
  })
  afterEach(async () => {
    world.restore()
    await t.close()
  })

  it.each(seeds)(
    'agrees everywhere, seed %i',
    async (seed) => {
      const rng = random(seed)
      const venue = await openVenue(t, rng, world)
      const evening = await busyEvening(venue, rng)
      try {
        const tally = await playDays(venue, rng, 24)
        await check(venue, tally)
        // Nothing is left for a person to decide, and the network was in fact bad.
        expect(await venue.till.call(paymentsApi.doubts)).toEqual([])
        for (const what of Object.keys(evening.drops)) lost.add(what)
      } catch (error) {
        // biome-ignore lint/suspicious/noConsole: the seed and its evening are how a failure is played again
        console.log([`seed ${seed}`, ...venue.tally.log, JSON.stringify(evening.drops)].join('\n'))
        throw error
      } finally {
        evening.close()
      }
    },
    120_000,
  )

  it('lost something on every line it has', () => {
    expect([...lost].sort()).toEqual([
      'answer of the card machine',
      'answer to the bridge',
      'answer to the till',
      'message of the payment company',
      'payment company unreachable',
    ])
  })
})
