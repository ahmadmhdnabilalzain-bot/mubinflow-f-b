/** What can happen in a day to the stock and what is owed for it, picked at random. */
import { catalogApi, ledgerApi, orderingApi, purchasingApi, stockApi } from '@mubinflow/contracts'
import { ApiError } from '../harness.ts'
import type { Random } from '../money-day/random.ts'
import { type Branch, KILO, type World } from './world.ts'

/** Refusals a person could meet in a real day. Anything else is a fault. */
const REFUSALS = new Set([
  'not_enough_stock',
  'not_enough_there',
  'out_of_stock',
  'sold_out',
  'order_state',
  'transfer_state',
  'count_open',
  'already_billed',
  'credit_too_high',
  'credit_too_much',
  'nothing_to_count',
])

export async function playDay(world: World, rng: Random, log: string[]) {
  const { branches, supplierIds, bought, sauce, all, menu } = world
  const today = () => world.clock.now().toISOString().slice(0, 10)
  const grams = (low: number, high: number) => rng.between(low, high) * 1_000
  const pack = (ingredientId: string, packs: number, priceFils: number) => ({
    ingredientId,
    packName: '1 kg',
    packQty: KILO,
    packs,
    priceFils,
  })
  const some = <T>(list: readonly T[], most: number) =>
    [...list].sort(() => (rng.chance(0.5) ? 1 : -1)).slice(0, rng.between(1, most))

  const moves: [number, string, (b: Branch, other: Branch) => Promise<unknown>][] = [
    [
      4,
      'order',
      async (b) =>
        b.till.call(purchasingApi.createOrder, {
          body: {
            supplierId: rng.pick(supplierIds),
            lines: some(bought, 3).map((i) => pack(i, rng.between(1, 8) * 1_000, rng.between(500, 4_000))),
          },
        }),
    ],
    [
      6,
      'delivery of an order',
      async (b) => {
        const open = (await b.till.call(purchasingApi.orders)).filter((o) =>
          ['approved', 'sent', 'partly_received'].includes(o.status),
        )
        if (open.length === 0) return 'none waiting'
        const order = rng.pick(open)
        const lines = order.lines.flatMap((l) => {
          const left = l.packs - Math.floor((l.receivedQty * 1_000) / l.packQty)
          if (left <= 0) return []
          const packs = rng.chance(0.4) ? Math.max(1_000, Math.floor(left / 2_000) * 1_000) : left
          const price = rng.chance(0.2) ? l.priceFils + rng.between(-100, 300) : l.priceFils
          return [{ ...pack(l.ingredientId, packs, Math.max(1, price)), orderLineId: l.id }]
        })
        if (lines.length === 0) return 'nothing left'
        return b.till.call(purchasingApi.receive, {
          body: { supplierId: order.supplierId, orderId: order.id, lines },
        })
      },
    ],
    [
      3,
      'delivery without an order',
      async (b) =>
        b.till.call(purchasingApi.receive, {
          body: {
            supplierId: rng.pick(supplierIds),
            lines: some(bought, 2).map((i) => ({
              ...pack(i, rng.between(1, 5) * 1_000, rng.between(500, 4_000)),
              ...(rng.chance(0.15) ? { freePacks: 1_000 } : {}),
            })),
          },
        }),
    ],
    [
      5,
      'bill of a delivery',
      async (b) => {
        const waiting = (await b.till.call(purchasingApi.receipts)).filter((r) => !r.billed)
        if (waiting.length === 0) return 'none unbilled'
        const receipt = rng.pick(waiting)
        const lines = receipt.lines
          .filter((l) => l.packs > 0 && !l.consigned)
          .map((l) => {
            const net = Math.max(1, l.valueFils + (rng.chance(0.3) ? rng.between(-200, 500) : 0))
            return {
              account: 'stock' as const,
              description: l.ingredientName,
              ingredientId: l.ingredientId,
              qty: (l.packQty * l.packs) / 1_000,
              netFils: net,
              vatFils: Math.round(net / 20),
              receiptLineId: l.id,
            }
          })
        if (lines.length === 0) return 'nothing to bill'
        return b.till.call(purchasingApi.postBill, {
          body: { supplierId: receipt.supplierId, number: `B-${rng.id().slice(0, 8)}`, date: today(), lines },
        })
      },
    ],
    [
      3,
      'payment',
      async () => {
        const open = await branches[0].office.call(ledgerApi.openBills)
        if (open.length === 0) return 'nothing owed'
        const bill = rng.pick(open)
        const amountFils = rng.chance(0.6) ? bill.openFils : rng.between(1, bill.openFils)
        return branches[0].office.call(ledgerApi.pay, {
          body: { date: today(), method: 'bank', bills: [{ billId: bill.id, amountFils }] },
        })
      },
    ],
    [
      2,
      'credit from a supplier',
      async (b) => {
        const bills = await b.till.call(purchasingApi.bills)
        if (bills.length === 0) return 'no bills'
        const bill = await b.till.call(purchasingApi.bill, { params: { id: rng.pick(bills).id } })
        const line = rng.pick(bill.lines)
        const netFils = Math.max(1, Math.round(line.netFils / rng.between(2, 6)))
        const returned = rng.chance(0.5) && line.qty ? Math.floor(line.qty / 4_000) * 1_000 : 0
        return b.till.call(purchasingApi.creditBill, {
          params: { id: bill.id },
          body: {
            number: `C-${rng.id().slice(0, 8)}`,
            date: today(),
            reason: returned ? 'Goods sent back' : 'Price corrected',
            lines: [
              { billLineId: line.id, netFils, vatFils: Math.round(netFils / 20), returnedQty: returned },
            ],
          },
        })
      },
    ],
    [
      3,
      'transfer sent',
      async (b, other) =>
        b.till.call(stockApi.createTransfer, {
          body: {
            direction: 'send',
            otherBranchId: other.id,
            lines: some(bought, 2).map((ingredientId) => ({ ingredientId, qty: grams(50, 900) })),
          },
        }),
    ],
    [
      4,
      'transfer received',
      async (b) => {
        const coming = (await b.till.call(stockApi.transfers)).filter(
          (x) => x.status === 'sent' && x.toBranchId === b.id,
        )
        if (coming.length === 0) return 'none coming'
        const transfer = rng.pick(coming)
        const short = rng.chance(0.25)
        return b.till.call(stockApi.moveTransfer, {
          params: { id: transfer.id },
          body: {
            action: 'receive',
            lines: transfer.lines.map((l) => ({
              ingredientId: l.ingredientId,
              qty: short ? Math.floor((l.sentQty ?? 0) / 2) : (l.sentQty ?? 0),
            })),
            ...(short ? { reason: 'Part of it was missing' } : {}),
          } as never,
        })
      },
    ],
    [
      2,
      'count',
      async (b) => {
        const { id } = await b.till.call(stockApi.startCount, { body: { kind: 'full' } })
        const sheet = await b.till.call(stockApi.countSheet, { params: { id } })
        for (const line of sheet.lines) {
          await b.till.call(stockApi.countLine, {
            params: { id },
            body: { ingredientId: line.ingredientId, placeId: line.placeId, qty: grams(0, 6_000) },
          })
        }
        await b.till.call(stockApi.submitCount, { params: { id } })
        return b.till.call(stockApi.closeCount, { params: { id }, body: { action: 'approve' } })
      },
    ],
    [
      4,
      'waste or staff meal',
      async (b) => {
        const dish = rng.chance(0.3)
        const kind = rng.chance(0.7) ? ('waste' as const) : ('staff_meal' as const)
        return b.till.call(stockApi.recordUsage, {
          body: {
            kind,
            ...(dish
              ? { menuItemId: menu.items.latte, qty: 1_000 }
              : { ingredientId: rng.pick(all), qty: grams(1, 300) }),
            ...(kind === 'waste' ? { reason: 'spoiled' as const } : {}),
          },
        })
      },
    ],
    [
      3,
      'batch of sauce',
      async (b) =>
        b.till.call(stockApi.produce, {
          body: {
            ingredientId: sauce,
            plannedQty: grams(200, 1_500),
            ...(rng.chance(0.3) ? { actualQty: grams(200, 1_500) } : {}),
          },
        }),
    ],
    [
      10,
      'sale',
      async (b) => {
        const order = await b.till.call(orderingApi.openOrder, { body: { channel: 'takeaway' } })
        return b.till.call(orderingApi.addLines, {
          params: { id: order.id },
          body: {
            send: true,
            lines: [
              rng.chance(0.5)
                ? {
                    menuItemId: menu.items.latte,
                    qty: rng.between(1, 3) * 1_000,
                    options: [{ optionId: menu.options['Full fat'] as string }],
                  }
                : {
                    menuItemId: menu.items.margherita,
                    qty: rng.between(1, 3) * 1_000,
                    options: [{ optionId: menu.options.Regular as string }],
                  },
            ],
          },
        })
      },
    ],
    [
      1,
      'menu off and on',
      async (b) => {
        const itemId = rng.pick([menu.items.latte, menu.items.margherita])
        await b.till.call(catalogApi.setAvailability, { body: { itemId, action: 'sold_out' } as never })
        return b.till.call(catalogApi.setAvailability, { body: { itemId, action: 'available' } as never })
      },
    ],
  ]
  const total = moves.reduce((s, [weight]) => s + weight, 0)
  const count = rng.between(8, 16)
  for (let n = 0; n < count; n += 1) {
    world.clock.set(new Date(world.clock.now().getTime() + 60_000).toISOString())
    let at = rng.between(1, total)
    let m = 0
    while (at > (moves[m] as (typeof moves)[number])[0]) at -= (moves[m++] as (typeof moves)[number])[0]
    const move = moves[m] as (typeof moves)[number]
    const i = rng.between(0, 1)
    const branch = branches[i] as Branch
    const what = `${branch.name}: ${move[1]}`
    try {
      const done = await move[2](branch, branches[1 - i] as Branch)
      log.push(typeof done === 'string' ? `${what} (${done})` : what)
    } catch (error) {
      if (!(error instanceof ApiError) || !REFUSALS.has(error.code)) {
        log.push(
          `${what}: FAILED ${error instanceof ApiError ? `${error.code} ${error.message}` : String(error)}`,
        )
        throw error
      }
      log.push(`${what}: refused, ${error.code}`)
    }
    await world.servers.venue.drainEvents()
    await world.servers.settled()
    await world.servers.cloud.drainEvents()
  }
}
