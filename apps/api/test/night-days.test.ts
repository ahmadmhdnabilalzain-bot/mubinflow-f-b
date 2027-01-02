import { afterEach, beforeEach, describe, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'
import { random } from './money-day/random.ts'
import { checkNight } from './night-day/checks.ts'
import { playNight } from './night-day/night.ts'
import { openClub } from './night-day/venue.ts'

/**
 * Random busy nights: tickets, the door, promoters, table minimums, bottle service, tabs with held cards, comps,
 * walk-outs and the valet, over midnight, with answers lost on the way. Then every figure is set beside every other.
 * A failing night prints its seed and what happened in it. MF_NIGHT_SEEDS=100:149 plays other nights.
 */

const [first, last] = (process.env.MF_NIGHT_SEEDS ?? '1:3').split(':').map(Number) as [number, number]
const seeds = Array.from({ length: last - first + 1 }, (_, i) => first + i)

describe('a random night', () => {
  let t: TestApp
  // An app to each night: they are played on the same dates, and would share its limits on public addresses.
  beforeEach(async () => {
    t = await createTestApp()
  })
  afterEach(() => t.close())

  it.each(seeds)(
    'agrees everywhere, seed %i',
    async (seed) => {
      const rng = random(seed)
      const club = await openClub(t, rng)
      const log: string[] = []
      try {
        const actions = Number(process.env.MF_NIGHT_ACTIONS ?? 90)
        const book = await playNight(t, club, rng, actions, log)
        await checkNight(t, club, book)
      } catch (error) {
        // biome-ignore lint/suspicious/noConsole: the seed and its night are how a failure is played again
        console.log(`seed ${seed}\n${log.join('\n')}`)
        throw error
      }
    },
    120_000,
  )
})
