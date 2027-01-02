import { identityApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp } from './harness.ts'
import { check, checkYearEnd, papers } from './money-day/checks.ts'
import { playDays } from './money-day/day.ts'
import { playGroup } from './money-day/group.ts'
import { payLaterWorld } from './money-day/online.ts'
import { random } from './money-day/random.ts'
import { furnish, openVenue, signInLater, VENUE, type Venue } from './money-day/venue.ts'
import { createTwoServers, everything, until } from './two-servers.ts'

/**
 * Random trading days, every figure of the money checked against every other: first many days on one server, then one
 * on a server in the venue with the line to the cloud down for a part of it. A failing day prints its seed and what
 * happened in it. MF_MONEY_SEEDS=100:149 plays other days, and the first of them on two servers.
 */

const [first, last] = (process.env.MF_MONEY_SEEDS ?? '1:10').split(':').map(Number) as [number, number]
const seeds = Array.from({ length: last - first + 1 }, (_, i) => first + i)
const twoServerSeed = process.env.MF_MONEY_SEEDS ? first : 3

describe('the money of a random day', () => {
  let t: TestApp
  let world: ReturnType<typeof payLaterWorld>
  beforeAll(async () => {
    t = await createTestApp()
    world = payLaterWorld()
  })
  afterAll(async () => {
    world.restore()
    await t.close()
  })

  it.each(seeds)(
    'agrees everywhere, seed %i',
    async (seed) => {
      const rng = random(seed)
      const venue = await openVenue(t, rng, world)
      try {
        await check(venue, await playDays(venue, rng))
        await checkYearEnd(venue)
      } catch (error) {
        // biome-ignore lint/suspicious/noConsole: the seed and its day are how a failure is played again
        console.log(`seed ${seed}\n${venue.tally.log.join('\n')}`)
        throw error
      }
    },
    60_000,
  )
})

describe('the money of two companies in one group', () => {
  let t: TestApp
  beforeAll(async () => {
    t = await createTestApp()
  })
  afterAll(() => t.close())

  it.each(seeds.slice(0, 1))(
    'stays apart and adds up, seed %i',
    async (seed) => {
      await playGroup(t, random(seed))
    },
    60_000,
  )
})

describe('the money of a random day with a server in the venue', () => {
  let servers: Awaited<ReturnType<typeof createTwoServers>>
  beforeAll(async () => {
    servers = await createTwoServers(VENUE)
  }, 60_000)
  afterAll(() => servers.close())

  it(`agrees on both servers, seed ${twoServerSeed}`, async () => {
    const rng = random(twoServerSeed)
    const { cloud, venue, company, menu } = servers
    const clock: Venue['clock'] = {
      set: (iso) => {
        cloud.clock.set(iso)
        venue.clock.set(iso)
      },
      advance: (by) => {
        cloud.clock.advance(by)
        venue.clock.advance(by)
      },
    }
    clock.set('2027-01-01T06:00:00Z')
    const set = await furnish(cloud, company, menu, rng)
    await servers.connect()
    const login = await venue.anonymous().call(identityApi.login, {
      body: { email: 'owner1@example.com', password: 'correct horse battery' },
    })
    if (login.next !== 'done') throw new Error('Sign-in did not finish')
    const till = new Client(venue.app, {
      token: login.token,
      branchId: company.branchId,
      companyId: company.companyId,
    })

    let down = false
    let cuts = 0
    const settle = async () => {
      await venue.drainEvents()
      // What the office does in the cloud waits for the line, as it would.
      if (down) return
      await servers.settled()
      await cloud.drainEvents()
    }
    const night = async () => {
      await venue.app.worker.runDueSchedules()
      await cloud.app.worker.runDueSchedules()
    }
    const line = {
      down: async () => {
        await servers.unplug()
        down = true
        cuts += 1
      },
      up: async () => {
        servers.cable.plugIn()
        down = false
        await servers.settled()
      },
    }
    const accountant = await signInLater(cloud, company)
    const here: Venue = {
      t: venue,
      till,
      clock,
      settle,
      night,
      line,
      accountant,
      guests: false,
      company,
      menu,
      ...set,
    }
    try {
      await check(here, await playDays(here, rng))
      expect(cuts).toBe(2)

      // The venue tells the same invoices and credit notes as the cloud.
      const atVenue = await figuresAt(till)
      const inCloud = await figuresAt(company.owner)
      expect(atVenue).toEqual(inCloud)

      const money = [
        'payments.payment',
        'payments.refund',
        'payments.shift',
        'payments.cash_movement',
        'payments.owed_refund',
        'tax.invoice',
        'tax.credit_note',
        'guests.value_entry',
      ]
      const both = () => Promise.all([everything(cloud, company), everything(venue, company)])
      await until('both to hold the same money', async () => {
        const [a, b] = await both()
        return money.every((table) => JSON.stringify(a[table]) === JSON.stringify(b[table]))
      })
      const [a] = await both()
      expect(a['payments.payment']?.length).toBeGreaterThan(5)
      await checkYearEnd(here)
    } catch (error) {
      // biome-ignore lint/suspicious/noConsole: the seed and its day are how a failure is played again
      console.log(`seed ${twoServerSeed}\n${set.tally.log.join('\n')}`)
      throw error
    }
  }, 120_000)
})

/** What both servers can tell: the papers. The books are kept in the cloud only. */
const figuresAt = async (who: Client) =>
  (await papers(who)).map(({ invoice, creditNotes }) => ({
    number: invoice.number,
    totals: invoice.totals,
    payments: invoice.payments,
    creditNotes: creditNotes.map((n) => [n.number, n.totals]),
  }))
