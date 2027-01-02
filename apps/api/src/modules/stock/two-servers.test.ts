import { stockApi as api, purchasingApi as buy, identityApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Client, type TestApp } from '../../../test/harness.ts'
import { createTwoServers, until } from '../../../test/two-servers.ts'

let servers: Awaited<ReturnType<typeof createTwoServers>>
/** The owner in the cloud, working on the branch that stays there. */
let office: Client
/** The store keeper in the venue, on the venue's own server. */
let venue: Client
let kitchen: string
let shop: string
const beef = crypto.randomUUID()
const cheese = crypto.randomUUID()
const supplier = crypto.randomUUID()

/** Enters a bill for goods that have just arrived: [ingredient, grams, fils]. */
const bill = (who: Client, branchId: string, number: string, ingredientId: string, g: number, fils: number) =>
  who.call(buy.postBill, {
    branchId,
    body: {
      supplierId: supplier,
      number,
      date: '2027-01-01',
      receiveNow: true,
      lines: [
        {
          account: 'stock',
          description: 'goods',
          ingredientId,
          qty: g * 1_000,
          netFils: fils,
          vatFils: 0,
        },
      ],
    },
  })

beforeAll(async () => {
  servers = await createTwoServers()
  const { company } = servers
  shop = company.branchId
  const owner = company.owner
  kitchen = (
    await owner.call(identityApi.createBranch, {
      body: { name: 'Central kitchen', emirate: 'DXB', venueTypes: ['cloud_kitchen'] },
    })
  ).id
  office = new Client(servers.cloud.app, { token: owner.token as string, branchId: kitchen })
  await owner.call(buy.saveSupplier, { params: { id: supplier }, body: { name: 'Gulf Foods' } })
  for (const [id, name] of [
    [beef, 'Beef mince'],
    [cheese, 'Mozzarella'],
  ] as const) {
    await owner.call(api.saveIngredient, {
      params: { id },
      body: { name, baseUnit: 'g', category: 'meat' },
    })
  }
  await owner.call(api.saveCosting, {
    body: { method: { kind: 'weighted_average' }, targetCostBp: 3_000, alertRiseBp: 500 },
  })
  await owner.call(api.saveRecipe, {
    params: { kind: 'item', id: servers.menu.items.margherita },
    body: { outputQty: 1_000, lines: [{ ingredientId: cheese, qty: 100_000 }] },
  })
  // 10 kg of beef at AED 40 in each branch.
  await bill(owner, shop, 'OPEN-1', beef, 10_000, 40_000)
  await bill(office, kitchen, 'OPEN-2', beef, 10_000, 40_000)
  await bill(office, kitchen, 'OPEN-3', cheese, 10_000, 30_000)
  await servers.cloud.drainEvents()
  await servers.connect()
  const login = await servers.venue.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  venue = new Client(servers.venue.app, { token: login.token, branchId: shop })
}, 60_000)
// The tests count on from one another. What an earlier one booked must be booked before a test reads its starting stock.
beforeEach(() => servers.settled())
afterAll(() => servers.close())

const query = <T>(t: TestApp, work: Parameters<TestApp['as']>[1]) => t.as(servers.company, work) as Promise<T>
const average = (t: TestApp) =>
  query<{ id: string; unitCostMicro: number } | undefined>(t, (ctx) =>
    ctx.tx
      .selectFrom('stock.average')
      .select(['id', 'unitCostMicro'])
      .where('ingredientId', '=', beef)
      .executeTakeFirst(),
  )
const onHand = async (who: Client, branchId: string, ingredientId = beef) =>
  (await who.call(api.list, { branchId })).find((r) => r.id === ingredientId)?.onHandQty
/** What the cloud believes both branches hold. It is not asked over the API: the venue's branch would be passed on. */
const held = (t: TestApp, branchId: string) =>
  query<number>(t, async (ctx) => {
    const row = await ctx.tx
      .selectFrom('stock.level')
      .select((eb) => eb.fn.sum<string>('qty').as('qty'))
      .where('branchId', '=', branchId)
      .where('ingredientId', '=', beef)
      .executeTakeFirst()
    return Number(row?.qty ?? 0)
  })
const transfer = (t: TestApp, id: string) =>
  query<{ status: string } | undefined>(t, (ctx) =>
    ctx.tx.selectFrom('stock.transfer').select('status').where('id', '=', id).executeTakeFirst(),
  )
const notices = async (who: Client, kind: string) =>
  (await who.call(identityApi.listNotifications, { query: {} })).items.filter((n) => n.kind === kind)
const both = (what: string, check: (t: TestApp) => Promise<boolean>) => servers.both(what, check)
async function reconnect() {
  servers.cable.plugIn()
  await servers.settled()
}

describe('stock with a server in the venue', () => {
  it('keeps one weighted average, worked out in the cloud from the bills of both', async () => {
    await until('the first average', async () => (await average(servers.venue)) !== undefined)
    const before = await average(servers.venue)
    expect(before?.unitCostMicro).toBe(40_000)
    await servers.unplug()
    // 20 kg at AED 50 here, 10 kg at AED 70 there.
    await bill(venue, shop, 'V-1', beef, 20_000, 100_000)
    await bill(office, kitchen, 'C-1', beef, 10_000, 70_000)
    await until('the office bill to be in the average', async () => {
      return (await average(servers.cloud))?.unitCostMicro === 50_000
    })
    await until('the venue to note its price', async () => {
      const rows = await query<unknown[]>(servers.venue, (ctx) =>
        ctx.tx.selectFrom('stock.price').select('id').where('ingredientId', '=', beef).execute(),
      )
      return rows.length === 3
    })
    // The venue keeps the last value it got.
    expect((await average(servers.venue))?.unitCostMicro).toBe(40_000)

    await reconnect()
    // 30 kg at AED 50 on average, then 20 kg at AED 50 more.
    await both('the same average everywhere', async (t) => (await average(t))?.unitCostMicro === 50_000)
    expect(await average(servers.venue)).toEqual(await average(servers.cloud))
    expect(before?.id).toBe((await average(servers.cloud))?.id)
    // Every bill reaches both sides, so "last bill" and "average of three" mean the same on both.
    await both('all four prices', async (t) => {
      const rows = await query<unknown[]>(t, (ctx) =>
        ctx.tx.selectFrom('stock.price').select('id').where('ingredientId', '=', beef).execute(),
      )
      return rows.length === 4
    })
    const marks = await query<unknown[]>(servers.venue, (ctx) =>
      ctx.tx.selectFrom('stock.averaged').select('id').execute(),
    )
    expect(marks).toEqual([])
  }, 60_000)

  it('keeps both recipes when the same dish was changed on both sides', async () => {
    const dish = { kind: 'item' as const, id: servers.menu.items.margherita }
    const save = (who: Client, qty: number) =>
      who.call(api.saveRecipe, {
        params: dish,
        body: { outputQty: 1_000, lines: [{ ingredientId: cheese, qty }] },
      })
    await servers.unplug()
    expect((await save(venue, 200_000)).version).toBe(2)
    expect((await save(office, 300_000)).version).toBe(2)
    await reconnect()
    await both('both versions', async (t) => {
      const rows = await query<unknown[]>(t, (ctx) =>
        ctx.tx.selectFrom('stock.recipeVersion').select('id').where('targetId', '=', dish.id).execute(),
      )
      return rows.length === 3
    })
    const here = await venue.call(api.recipe, { params: dish })
    const there = await office.call(api.recipe, { params: dish })
    expect(here.lines).toEqual(there.lines)
    // The next change goes on from there.
    expect((await save(office, 250_000)).version).toBe(3)
  }, 60_000)

  it('shows a venue bill as paid when the cloud pays it, and open again when the cheque bounces', async () => {
    const { id } = await bill(venue, shop, 'V-2', cheese, 1_000, 3_000)
    await servers.settled()
    const paymentId = crypto.randomUUID()
    const pay = (amountFils: number) =>
      servers.cloud.as(servers.company, (ctx) =>
        ctx.emit('ledger.supplier_paid', {
          paymentId,
          supplierId: supplier,
          date: '2027-01-02',
          bills: [{ billId: id, amountFils }],
        }),
      )
    const status = async () => (await venue.call(buy.bills)).find((b) => b.id === id)?.status
    await pay(3_000)
    await servers.cloud.drainEvents()
    await until('the venue to see the payment', async () => (await status()) === 'paid')
    await pay(-3_000)
    await pay(-3_000)
    await servers.cloud.drainEvents()
    await until('the venue to see the bounce', async () => (await status()) === 'open')
  }, 60_000)

  it('moves stock from the cloud kitchen to the venue and back', async () => {
    const shopBefore = await held(servers.venue, shop)
    const kitchenBefore = await held(servers.cloud, kitchen)
    const out = await office.call(api.createTransfer, {
      body: { direction: 'send', otherBranchId: shop, lines: [{ ingredientId: beef, qty: 2_000_000 }] },
    })
    await until('the venue to hear of it', async () => {
      const found = await notices(venue, 'stock.transfer_sent')
      return found.length === 1 && (await transfer(servers.venue, out.id))?.status === 'sent'
    })
    await venue.call(api.moveTransfer, { params: { id: out.id }, body: { action: 'receive' } })
    await both('the receipt', async (t) => (await transfer(t, out.id))?.status === 'received')
    await until('the cloud to count the venue stock', async () => {
      return (await held(servers.cloud, shop)) === shopBefore + 2_000_000
    })
    expect(await onHand(venue, shop)).toBe(shopBefore + 2_000_000)
    expect(await held(servers.cloud, kitchen)).toBe(kitchenBefore - 2_000_000)

    const back = await venue.call(api.createTransfer, {
      body: { direction: 'send', otherBranchId: kitchen, lines: [{ ingredientId: beef, qty: 500_000 }] },
    })
    await until('the cloud to hear of it', async () => (await transfer(servers.cloud, back.id)) !== undefined)
    await servers.cloud.drainEvents()
    await office.call(api.moveTransfer, { params: { id: back.id }, body: { action: 'receive' } })
    await both('the receipt', async (t) => (await transfer(t, back.id))?.status === 'received')
    await until('both to count the same', async () => {
      return (
        (await held(servers.cloud, shop)) === shopBefore + 1_500_000 &&
        (await held(servers.cloud, kitchen)) === kitchenBefore - 1_500_000
      )
    })
    // Nothing was refused by the cloud on the way up.
    const conflicts = await query<unknown[]>(servers.cloud, (ctx) =>
      ctx.tx
        .selectFrom('platform.syncConflict')
        .select('reason')
        .where('reason', '=', 'other_branch')
        .execute(),
    )
    expect(conflicts).toEqual([])
  }, 60_000)

  it('lets only the receiving side close goods that are on the way, so none are lost', async () => {
    const shopBefore = await held(servers.venue, shop)
    const kitchenBefore = await held(servers.cloud, kitchen)
    const send = (who: Client, to: string) =>
      who.call(api.createTransfer, {
        body: { direction: 'send', otherBranchId: to, lines: [{ ingredientId: beef, qty: 1_000_000 }] },
      })
    const refused = await send(office, shop)
    const returned = await send(venue, kitchen)
    await until('both to arrive', async () => {
      const [here, there] = [
        await transfer(servers.venue, refused.id),
        await transfer(servers.cloud, returned.id),
      ]
      return here !== undefined && there !== undefined
    })
    await servers.unplug()
    // The sender cannot call them back: the receiver may be taking them in at this moment.
    for (const [who, id] of [
      [office, refused.id],
      [venue, returned.id],
    ] as const) {
      await expect(
        who.call(api.moveTransfer, { params: { id }, body: { action: 'cancel' } }),
      ).rejects.toMatchObject({ code: 'transfer_away' })
    }
    await venue.call(api.moveTransfer, { params: { id: refused.id }, body: { action: 'cancel' } })
    await office.call(api.moveTransfer, {
      params: { id: returned.id },
      body: { action: 'receive', lines: [{ ingredientId: beef, qty: 0 }] },
    })
    await reconnect()
    await both('both refused', async (t) => {
      const [a, b] = [await transfer(t, refused.id), await transfer(t, returned.id)]
      return a?.status === 'cancelled' && b?.status === 'cancelled'
    })
    await until('the goods to be back where they came from', async () => {
      return (
        (await held(servers.venue, shop)) === shopBefore &&
        (await held(servers.cloud, shop)) === shopBefore &&
        (await held(servers.cloud, kitchen)) === kitchenBefore
      )
    })
  }, 60_000)

  it('keeps goods that were sent while the request for them was being dropped', async () => {
    const kitchenBefore = await held(servers.cloud, kitchen)
    const shopBefore = await held(servers.venue, shop)
    const { id } = await venue.call(api.createTransfer, {
      body: { direction: 'request', otherBranchId: kitchen, lines: [{ ingredientId: beef, qty: 1_000_000 }] },
    })
    await until('the kitchen to be told', async () => {
      return (await notices(office, 'stock.transfer_requested')).length === 1
    })
    await servers.unplug()
    await office.call(api.moveTransfer, {
      params: { id },
      body: { action: 'send', lines: [{ ingredientId: beef, qty: 1_000_000 }] },
    })
    await venue.call(api.moveTransfer, { params: { id }, body: { action: 'cancel' } })
    await reconnect()
    await both('the goods to count as on the way', async (t) => (await transfer(t, id))?.status === 'sent')
    await venue.call(api.moveTransfer, { params: { id }, body: { action: 'receive' } })
    await until('both to count the same', async () => {
      return (
        (await held(servers.cloud, shop)) === shopBefore + 1_000_000 &&
        (await held(servers.cloud, kitchen)) === kitchenBefore - 1_000_000
      )
    })
  }, 60_000)

  it('keeps company-wide decisions in the cloud and warns about expiry where the food is', async () => {
    await expect(
      venue.call(api.saveCosting, {
        body: { method: { kind: 'last_bill' }, targetCostBp: 3_000, alertRiseBp: 500 },
      }),
    ).rejects.toMatchObject({ code: 'cloud_only' })
    await owner().call(buy.saveSupplier, {
      params: { id: supplier },
      body: { name: 'Gulf Foods', licenceExpiresOn: '2027-01-20' },
    })
    await until('the venue to know the licence date', async () => {
      const known = (await venue.call(buy.suppliers)).find((s) => s.id === supplier)
      return known?.licenceExpiresOn === '2027-01-20'
    })
    await servers.unplug()
    await venue.call(buy.receive, {
      body: {
        supplierId: supplier,
        lines: [
          {
            ingredientId: cheese,
            packName: 'Block',
            packQty: 1_000_000,
            packs: 1_000,
            priceFils: 3_000,
            expiresOn: '2027-01-03',
            temperatureTenthC: 30,
          },
        ],
      },
    })
    await servers.venue.drainEvents()
    for (const t of [servers.cloud, servers.venue]) {
      t.clock.set('2027-01-02T08:00:00Z')
      await t.app.worker.runDueSchedules()
    }
    expect(await notices(venue, 'stock.expiring')).toHaveLength(1)
    expect(await notices(venue, 'purchasing.licence_expiring')).toHaveLength(1)
    await reconnect()
    await until('the warning to reach the office', async () => {
      return (await notices(owner(), 'stock.expiring')).length === 1
    })
    expect(await notices(owner(), 'purchasing.licence_expiring')).toHaveLength(1)
  }, 60_000)
})

describe('a delivery the venue never saw', () => {
  it('still gives the venue a cost, the same as the cloud uses for its books', async () => {
    await servers.settled()
    const flour = crypto.randomUUID()
    await owner().call(api.saveIngredient, {
      params: { id: flour },
      body: { name: 'Flour', baseUnit: 'g', category: 'dry' },
    })
    // Delivered to the central kitchen only, at AED 3 a kilo, and not billed yet.
    await office.call(buy.receive, {
      body: {
        supplierId: supplier,
        lines: [{ ingredientId: flour, packName: '1 kg', packQty: 1_000_000, packs: 5_000, priceFils: 300 }],
      },
    })
    await servers.settled()
    const cost = async (who: Client, branchId: string) =>
      (await who.call(api.list, { branchId })).find((i) => i.id === flour)?.unitCostMicro
    const there = await cost(office, kitchen)
    expect(there).toBeGreaterThan(0)
    expect(await cost(venue, shop)).toBe(there)
  }, 60_000)
})

const owner = () => servers.company.owner
