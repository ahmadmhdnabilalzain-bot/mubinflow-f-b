/** The delivery app side of the demo: two apps, two drivers, a few orders, one payout that does not quite match. */
import { channelsApi } from '@mubinflow/contracts'
import { addDays, formatAed, newId } from '@mubinflow/core'
import { type DemoVenue, minutesAfter } from './venue.ts'

export async function openDeliveries(venue: DemoVenue, today: string, now: Date): Promise<void> {
  const { owner, clock } = venue
  clock.moveTo(now)
  const account = (app: 'talabat' | 'deliveroo', name: string, mode: 'test' | 'by_hand') => ({
    app,
    name,
    mode,
    vatSeller: 'restaurant' as const,
    rules: {
      autoAccept: false,
      autoMaxFils: 30_000,
      autoMaxCooking: 8,
      autoHoldNotes: true,
      alertAfterMinutes: 2,
      lateAfterMinutes: 10,
      whenCutOff: 'refuse' as const,
      packagingFils: 150,
    },
    terms: { commissionBp: 2_500, commissionOn: 'full_price' as const, feePerOrderFils: 0 },
    pricing: { markupBp: 1_000, roundToFils: 100 },
  })
  const talabat = newId()
  await owner.call(channelsApi.saveApp, {
    params: { id: talabat },
    body: account('talabat', 'Talabat', 'test'),
  })
  await owner.call(channelsApi.saveApp, {
    params: { id: newId() },
    body: account('deliveroo', 'Deliveroo', 'by_hand'),
  })
  const drivers = [
    { id: newId(), name: 'Bilal Khan', phone: '050 000 0101', licence: addDays(today, 400) },
    { id: newId(), name: 'Ramesh Nair', phone: '050 000 0102', licence: addDays(today, 12) },
  ]
  for (const { id, licence, ...driver } of drivers) {
    await owner.call(channelsApi.saveDriver, {
      params: { id },
      body: { ...driver, expires: { licence, rider_permit: licence } },
    })
  }

  const menu = await owner.call(channelsApi.menu, { params: { id: talabat } })
  // Dishes that need no choosing, so that the demo's stock is used the ordinary way.
  const dishes = menu.items.filter((i) => !i.leftOut && !i.notAllowed && !i.soldOut && i.options.length === 0)
  const typed = async (code: string, from: number, ownDelivery = false) => {
    const chosen = [dishes[from % dishes.length], dishes[(from + 3) % dishes.length]]
    const { order } = await owner.call(channelsApi.typeOrder, {
      body: {
        appId: talabat,
        code,
        lines: chosen.flatMap((d) => (d ? [{ menuItemId: d.menuItemId, qty: 1 }] : [])),
        ownDelivery,
        ...(ownDelivery ? { address: 'Marina Gate 2, flat 1804', phone: '050 000 0199' } : {}),
      },
    })
    return order
  }
  const done = []
  for (const [i, code] of ['4411', '4412', '4413', '4414'].entries()) {
    const order = await typed(code, i * 2)
    await owner.call(channelsApi.handOver, { params: { id: order.id } })
    done.push(order)
  }
  await venue.settle()

  // The app paid for three of them and kept more than agreed on one.
  const rows = done.slice(0, 3).map((order, i) => {
    const commission = Math.round(order.totalFils * (i === 1 ? 0.3 : 0.25))
    const vat = Math.round(commission * 0.05)
    return {
      ref: order.code,
      date: today,
      gross: formatAed(order.totalFils),
      commission: formatAed(commission),
      commissionVat: formatAed(vat),
      net: formatAed(order.totalFils - commission - vat),
    }
  })
  await owner.call(channelsApi.readStatement, {
    body: { appId: talabat, fileName: 'talabat-week.xlsx', paidOn: today, columns: {}, rows },
  })

  const own = await typed('4415', 1, true)
  await owner.call(channelsApi.assign, {
    params: { id: own.orderId as string },
    body: { driverId: drivers[0]?.id ?? null },
  })
  // One is waiting for an answer.
  clock.moveTo(minutesAfter(now, 1))
  await owner.call(channelsApi.testOrder, { params: { id: talabat } })
  await venue.settle()
  // Back to now, or what is raised next would be stamped in a minute that never comes.
  clock.moveTo(now)
}
