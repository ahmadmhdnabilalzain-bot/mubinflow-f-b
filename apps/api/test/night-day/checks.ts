import { nightlifeApi, orderingApi, stockApi, valetApi } from '@mubinflow/contracts'
import { expect } from 'vitest'
import { commission } from '../../src/modules/nightlife/domain/rules.ts'
import type { TestApp } from '../harness.ts'
import { check, figures } from '../money-day/checks.ts'
import type { Venue } from '../money-day/venue.ts'
import type { Notebook } from './night.ts'
import type { Club } from './venue.ts'

/** At the end of the night everybody's figures are set beside the notebook. */
export async function checkNight(t: TestApp, club: Club, book: Notebook): Promise<void> {
  const { company, eventId } = club
  const who = company.owner

  // Money: invoices, drawer, card machine, tips, VAT return and the books.
  await check({ t, company } as Venue, book)

  // The door: who came, who is inside, and no list place used twice.
  const report = await who.call(nightlifeApi.report, { params: { id: eventId } })
  const event = await who.call(nightlifeApi.event, { params: { id: eventId } })
  expect(report.admitted, 'admitted').toBe(book.admitted)
  expect(report.refused, 'refused').toBe(book.refused)
  expect(event.event.inside, 'inside').toBe(book.inside)
  const list = await who.call(nightlifeApi.entries, { params: { id: eventId } })
  expect(list.filter((e) => e.status === 'listed')).toHaveLength(book.entries.length)
  for (const entry of book.entries) {
    const told = list.find((e) => e.id === entry.id)
    expect(told?.arrived, `arrived on ${told?.name}`).toBe(entry.arrived)
    expect(entry.arrived).toBeLessThanOrEqual(entry.places)
  }
  expect((await who.call(nightlifeApi.doorBoard)).unpaid, 'door bills left unpaid').toEqual([])

  // Every table paid its minimum, or a manager let it go.
  const { tables } = await who.call(nightlifeApi.vipBoard, { query: { eventId } })
  const bookings = await t.as(company, (ctx) =>
    ctx.tx
      .selectFrom('nightlife.vipBooking')
      .select(['orderId', 'minSpendFils', 'shortfall', 'tableId'])
      .where('eventId', '=', eventId)
      .where('status', '<>', 'cancelled')
      .execute(),
  )
  expect(tables.length).toBe(club.minimums.length)
  const orders = new Map(
    await Promise.all(
      [...book.orders].map(
        async (id) => [id, await who.call(orderingApi.order, { params: { id } })] as const,
      ),
    ),
  )
  const creditOn = async (orderId: string) =>
    t.as(company, async (ctx) => {
      const rows = await ctx.tx
        .selectFrom('nightlife.creditUse')
        .select('amountFils')
        .where('orderId', '=', orderId)
        .execute()
      return rows.reduce((s, r) => s + Number(r.amountFils), 0)
    })
  for (const booking of bookings) {
    const order = orders.get(booking.orderId as string)
    if (!order || order.status === 'cancelled' || book.waived.has(order.id)) continue
    const spent = order.totals.totalFils + (await creditOn(order.id))
    // A bill given away is not topped up.
    expect(spent, `minimum of order ${order.number}`).toBeGreaterThanOrEqual(
      Math.min(booking.minSpendFils, spent + givenOn(order)),
    )
  }

  // Bottles: each one on a bill was followed to its table and taken off the shelf.
  const bottles = [...orders.values()]
    .flatMap((o) => (o.status === 'cancelled' ? [] : o.lines))
    .filter((l) => l.menuItemId === club.menu.items.bottle && l.state === 'sent')
    .reduce((s, l) => s + l.qty / 1_000, 0)
  expect(report.bottles.sold, 'bottles sold').toBe(bottles)
  expect(report.bottles.delivered, 'bottles delivered').toBe(book.bottlesDelivered)
  expect(report.bottles.missing, 'bottles missing').toEqual([])
  const shelf = (await who.call(stockApi.list)).find((i) => i.id === club.bottleStock)
  expect(shelf?.onHandQty, 'bottles taken from stock').toBe(-1_000 * bottles || 0)

  // What was given away, and what the night took.
  expect(report.compFils, 'given away').toBe(book.compFils)
  const { sold, credited } = await figures(who)
  expect(report.takingsFils, 'takings').toBe(sold.net - credited.net)

  // Promoters: their guests, what those spent, and what is owed to them.
  const traced = new Map<string, string>()
  const { traced: t0 } = book
  for (const source of [t0.bookings, t0.covers, t0.tabs, t0.credit]) {
    for (const [orderId, promoter] of source) if (!traced.has(orderId)) traced.set(orderId, promoter)
  }
  let owed = 0
  for (const promoter of club.promoters) {
    const guests = book.came.get(promoter.id) ?? 0
    let spendFils = 0
    for (const [orderId, by] of traced) {
      const order = orders.get(orderId)
      if (by !== promoter.id || !order || order.status === 'cancelled') continue
      spendFils += order.totals.netFils + order.totals.serviceChargeFils
    }
    const due = commission(promoter, guests, spendFils)
    owed += due
    const told = report.promoters.find((p) => p.name === promoter.name)
    expect(
      {
        guests: told?.guests ?? 0,
        spendFils: told?.spendFils ?? 0,
        commissionFils: told?.commissionFils ?? 0,
      },
      `promoter ${promoter.name}`,
    ).toEqual({ guests, spendFils, commissionFils: due })
  }
  expect(report.commissionFils, 'commission').toBe(owed)

  expect(await who.call(valetApi.list), 'cars left').toEqual([])

  // The card machine: what was to be taken from held cards is what was booked.
  const tasks = await who.call(nightlifeApi.terminalTasks)
  const toTake = tasks.filter((x) => x.action === 'take').reduce((s, x) => s + x.amountFils, 0)
  expect(toTake, 'to take on the card machine').toBe(book.capturedFils)
  expect(await who.call(nightlifeApi.tabs).then((x) => x.filter((tab) => tab.status === 'open'))).toEqual([])
}

const givenOn = (order: { lines: { grossFils: number; amountFils: number; state: string }[] }) =>
  order.lines.filter((l) => l.state === 'sent').reduce((s, l) => s + l.grossFils - l.amountFils, 0)
