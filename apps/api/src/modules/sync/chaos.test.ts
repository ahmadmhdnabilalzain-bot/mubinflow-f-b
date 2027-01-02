import { identityApi, syncApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { TestApp } from '../../../test/harness.ts'
import {
  createTwoServers,
  everything,
  invoiceNumbers,
  linkOf,
  sell,
  until,
} from '../../../test/two-servers.ts'
import { withCompany } from '../../platform/db.ts'

let servers: Awaited<ReturnType<typeof createTwoServers>>
beforeAll(async () => {
  servers = await createTwoServers()
  await servers.connect()
})
afterAll(() => servers.close())

/** The same numbers every run, so a failure can be repeated. MF_CHAOS_SEED tries another evening. */
function dice(seed: number) {
  let state = seed
  return (sides: number) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648
    return Math.floor((state / 2_147_483_648) * sides)
  }
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('random work on both servers while the cable comes and goes', () => {
  it('ends with the same records on both, every sale once, and no gap in the numbers', async () => {
    const { cloud, venue, company, menu, cable } = servers
    const roll = dice(Number(process.env.MF_CHAOS_SEED ?? 20_270_101))
    const items = Object.values(menu.items)
    const anyItem = () => items[roll(items.length)] ?? menu.items.latte
    let sales = 0

    const work: ((t: TestApp) => Promise<unknown>)[] = [
      (t) => {
        const [id, price] = [anyItem(), 1_000 + roll(5_000)]
        return t.as(company, ({ tx }) =>
          tx.updateTable('catalog.item').set({ priceFils: price }).where('id', '=', id).execute(),
        )
      },
      (t) => {
        const value = roll(100)
        return t.as(company, (ctx) => ctx.saveSetting('test.colour', value, null))
      },
      // A dish and its place in the menu, which refers to it.
      (t) => {
        const name = `Dish ${roll(100_000)}`
        return t.as(company, async ({ tx, newId, companyId, now: _ }) => {
          const id = newId.call({ now: new Date() })
          await tx
            .insertInto('catalog.item')
            .values({ id, companyId, brandId: menu.brandId, name, nameAr: name, priceFils: 1_000 })
            .execute()
          await pause(roll(8))
          await tx
            .insertInto('catalog.sectionItem')
            .values({
              id: crypto.randomUUID(),
              companyId,
              sectionId: menu.sectionId,
              itemId: id,
              position: 9,
            })
            .execute()
        })
      },
      (t) =>
        t.as(company, async ({ tx }) => {
          const row = await tx
            .selectFrom('catalog.sectionItem')
            .select('id')
            .where('position', '=', 9)
            .orderBy('id')
            .limit(1)
            .executeTakeFirst()
          if (row) await tx.deleteFrom('catalog.sectionItem').where('id', '=', row.id).execute()
        }),
      () => {
        sales += 1
        return sell(venue, company, 500 + roll(9_000))
      },
    ]

    const running: Promise<unknown>[] = []
    for (let i = 0; i < 240; i++) {
      const job = work[roll(work.length)]
      const side = roll(2) === 0 ? cloud : venue
      if (job) running.push(job(side))
      if (roll(30) === 0) cable.unplug()
      else if (roll(10) === 0) cable.plugIn()
      if (roll(4) === 0) await pause(roll(30))
      if (running.length >= 8) await Promise.all(running.splice(0))
    }
    await Promise.all(running)
    cable.plugIn()
    await servers.settled()
    await until('nothing to be left waiting', async () =>
      (await company.owner.call(syncApi.listServers)).every((s) => s.waitingChanges === 0),
    )
    await until(
      'the same records on both servers',
      async () =>
        JSON.stringify(await everything(venue, company)) === JSON.stringify(await everything(cloud, company)),
    ).catch(async () => {
      expect(await everything(venue, company)).toEqual(await everything(cloud, company))
    })

    const expected = Array.from({ length: sales }, (_, i) => `B1-${String(i + 1).padStart(6, '0')}`)
    expect(sales).toBeGreaterThan(20)
    expect(await invoiceNumbers(cloud, company)).toEqual(expected)
  }, 60_000)

  it('gives a branch its invoice prefix before its first sale, so no two servers choose the same', async () => {
    const fresh = await createTwoServers()
    try {
      const second = await fresh.company.owner.call(identityApi.createBranch, {
        body: { name: 'Second', emirate: 'AUH', venueTypes: ['cafe'] },
      })
      await fresh.connect()
      await fresh.unplug()
      const there = await sell(fresh.venue, fresh.company, 1_000)
      const here = await sell(fresh.cloud, { ...fresh.company, branchId: second.id }, 1_000)
      expect([there.number, here.number]).toEqual(['B1-000001', 'B2-000001'])
    } finally {
      await fresh.close()
    }
  })

  it('keeps the order when a long job writes a detail of a record that was made meanwhile', async () => {
    const { cloud, venue, company, menu } = servers
    const itemId = crypto.randomUUID()
    const row = { companyId: company.companyId }
    // The long job starts first and gets the lower transaction number, but writes the detail last.
    await cloud.as(company, async ({ tx }) => {
      await tx.updateTable('catalog.menu').set({ name: 'Long job' }).where('id', '=', menu.menuId).execute()
      await withCompany(cloud.app.services.side, company.companyId, (other) =>
        other
          .insertInto('catalog.item')
          .values({ ...row, id: itemId, brandId: menu.brandId, name: 'New', nameAr: 'جديد', priceFils: 1 })
          .execute(),
      )
      await tx
        .insertInto('catalog.sectionItem')
        .values({ ...row, id: crypto.randomUUID(), sectionId: menu.sectionId, itemId, position: 1 })
        .execute()
    })
    const placed = () =>
      venue.as(company, ({ tx }) =>
        tx.selectFrom('catalog.sectionItem').select('id').where('itemId', '=', itemId).execute(),
      )
    await until('the detail in the venue', async () => (await placed()).length === 1)
  })
})

describe('a lost venue server', () => {
  it('is replaced by the cloud, which never repeats a number, and late sales still arrive', async () => {
    const { cloud, venue, company } = servers
    await servers.settled()
    const before = (await invoiceNumbers(cloud, company)).length
    await servers.unplug()
    await sell(venue, company, 1_100)
    await sell(venue, company, 1_200)

    await expect(
      company.owner.call(syncApi.takeBack, { params: { branchId: company.branchId }, body: {} }),
    ).rejects.toMatchObject({ code: 'venue_offline' })
    await company.owner.call(syncApi.takeBack, {
      params: { branchId: company.branchId },
      body: { force: true },
    })
    const first = await sell(cloud, company, 900)
    expect(first.number).toMatch(/^B1A-/)

    // The computer turns up again and is switched on.
    servers.cable.plugIn()
    await until('the venue to stop', async () => (await linkOf(venue)).state === 'replaced')
    await until('the late sales', async () => (await invoiceNumbers(cloud, company)).length === before + 3)
    const numbers = await invoiceNumbers(cloud, company)
    expect(new Set(numbers).size).toBe(numbers.length)
    const notices = await cloud.as(company, ({ tx }) =>
      tx.selectFrom('platform.notification').select('kind').where('kind', '=', 'sync.late_records').execute(),
    )
    expect(notices).toHaveLength(1)
  })
})
