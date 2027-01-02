/**
 * Random weeks of buying, cooking, counting and moving stock in two branches, one of them on a server of its own.
 * Every night the books are checked against the shelves, the shelves against their movements, and what suppliers are
 * owed against the bills. A failing week prints its seed and what happened. MF_STOCK_SEEDS=10:29 plays other weeks.
 */
import { describe, it } from 'vitest'
import { random } from './money-day/random.ts'
import { checkBooks } from './stock-weeks/checks.ts'
import { playDay } from './stock-weeks/day.ts'
import { openWorld } from './stock-weeks/world.ts'

const [first, last] = (process.env.MF_STOCK_SEEDS ?? '1:2').split(':').map(Number) as [number, number]
const seeds = Array.from({ length: last - first + 1 }, (_, i) => first + i)
const DAYS = Number(process.env.MF_STOCK_DAYS ?? 7)

describe('random weeks of stock and suppliers', () => {
  it.each(seeds)(
    'keeps the books, the shelves and what is owed in step, seed %i',
    async (seed) => {
      const rng = random(seed)
      const world = await openWorld(rng)
      const log: string[] = []
      const night = async () => {
        await world.servers.venue.app.worker.runDueSchedules()
        await world.servers.cloud.app.worker.runDueSchedules()
        await world.servers.venue.drainEvents()
        await world.servers.settled()
        await world.servers.cloud.drainEvents()
      }
      try {
        for (let day = 1; day <= DAYS; day += 1) {
          const date = new Date(Date.UTC(2027, 0, day)).toISOString().slice(0, 10)
          world.clock.set(`${date}T06:00:00Z`)
          log.push(`--- ${date}`)
          await playDay(world, rng, log)
          await checkBooks(world, `${date} evening`)
          world.clock.set(`${new Date(Date.UTC(2027, 0, day + 1)).toISOString().slice(0, 10)}T02:00:00Z`)
          await night()
          await checkBooks(world, `${date} night`, { values: true })
        }
      } catch (error) {
        // biome-ignore lint/suspicious/noConsole: the seed and its week are how a failure is played again
        console.log(`seed ${seed}\n${log.join('\n')}`)
        throw error
      } finally {
        await world.servers.close()
      }
    },
    600_000,
  )
})
