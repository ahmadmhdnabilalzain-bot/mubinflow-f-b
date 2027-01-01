import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTwoServers, until } from '../../../test/two-servers.ts'

/** Which rows reach a server in a venue. Modules choose 'up' or 'both' and branch_id by these rules. */
let servers: Awaited<ReturnType<typeof createTwoServers>>
beforeAll(async () => {
  servers = await createTwoServers()
  await servers.connect()
}, 30_000)
afterAll(() => servers.close())

const atVenue = (table: 'reservations.occupancy' | 'catalog.availability' | 'catalog.item', id: string) =>
  servers.venue.as(
    servers.company,
    async (ctx) =>
      (await ctx.tx.selectFrom(table).select('id').where('id', '=', id).executeTakeFirst()) !== undefined,
  )

it('sends a venue the rows of its own branch and the shared ones, never those of another branch', async () => {
  const own = servers.company.branchId
  const other = crypto.randomUUID()
  const ids = await servers.cloud.as(servers.company, async (ctx) => {
    // 'up'
    const occupancy = async (branchId: string) => {
      const id = ctx.newId()
      await ctx.tx
        .insertInto('reservations.occupancy')
        .values({
          id,
          companyId: ctx.companyId,
          branchId,
          orderId: ctx.newId(),
          openedAt: ctx.now.toISOString(),
        })
        .execute()
      return id
    }
    // 'both'
    const availability = async (branchId: string) => {
      const id = ctx.newId()
      await ctx.tx
        .insertInto('catalog.availability')
        .values({
          id,
          companyId: ctx.companyId,
          branchId,
          itemId: servers.menu.items.latte,
          soldOut: true,
          reason: 'kitchen',
        })
        .execute()
      return id
    }
    return {
      up: { own: await occupancy(own), other: await occupancy(other) },
      both: { own: await availability(own), other: await availability(other) },
    }
  })
  // Written last, so everything before it was handled when it is there.
  const last = await servers.cloud.as(servers.company, async (ctx) => {
    const { id } = await ctx.tx
      .updateTable('catalog.item')
      .set({ priceFils: 9_900 })
      .where('id', '=', servers.menu.items.latte)
      .returning('id')
      .executeTakeFirstOrThrow()
    return id
  })
  await until('the shared record to arrive', async () =>
    servers.venue.as(
      servers.company,
      async (ctx) =>
        (
          await ctx.tx
            .selectFrom('catalog.item')
            .select('priceFils')
            .where('id', '=', last)
            .executeTakeFirstOrThrow()
        ).priceFils === 9_900,
    ),
  )
  expect(await atVenue('reservations.occupancy', ids.up.own)).toBe(true)
  expect(await atVenue('catalog.availability', ids.both.own)).toBe(true)
  expect(await atVenue('reservations.occupancy', ids.up.other)).toBe(false)
  expect(await atVenue('catalog.availability', ids.both.other)).toBe(false)
})
