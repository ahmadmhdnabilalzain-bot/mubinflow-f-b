import type { NightReport } from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { orderView } from '../../ordering/index.ts'
import { commission } from '../domain/rules.ts'

/*
 * Who really brought guests, and what those spent: their VIP tables, their cover charges, and the bills opened on or
 * paid partly with the wristbands they came in with.
 */

interface Promoter {
  id: string
  name: string
  kind: string
  perGuestFils: number
  spendBp: number
}

export async function promoterRows(
  ctx: Ctx,
  eventId: string,
  day: string,
  promoters: readonly Promoter[],
  closingHour: number,
): Promise<NightReport['promoters']> {
  const listed = await ctx.tx
    .selectFrom('nightlife.listEntry')
    .select(['id', 'promoterId', 'plusOnes'])
    .where('eventId', '=', eventId)
    .where('status', '=', 'listed')
    .where('promoterId', 'is not', null)
    .execute()
  const ofEntry = new Map(listed.map((e) => [e.id, e.promoterId as string]))
  const admissions = await ctx.tx
    .selectFrom('nightlife.admission')
    .select(['entryId', 'people', 'reentry', 'wristband'])
    .where('eventId', '=', eventId)
    .where('direction', '=', 'in')
    .execute()
  const came = new Map<string, number>()
  const ofWristband = new Map<string, string>()
  for (const a of admissions) {
    const promoter = a.entryId ? ofEntry.get(a.entryId) : undefined
    if (!promoter) continue
    if (!a.reentry) came.set(promoter, (came.get(promoter) ?? 0) + a.people)
    if (a.wristband) ofWristband.set(a.wristband, promoter)
  }

  // Each bill once, to whoever it is first traced to.
  const bills = new Map<string, string>()
  const credit = (orderId: string | null, promoter: string | undefined) => {
    if (orderId && promoter && !bills.has(orderId)) bills.set(orderId, promoter)
  }
  const bookings = await ctx.tx
    .selectFrom('nightlife.vipBooking')
    .select(['promoterId', 'orderId'])
    .where('eventId', '=', eventId)
    .where('orderId', 'is not', null)
    .where('promoterId', 'is not', null)
    .execute()
  for (const booking of bookings) credit(booking.orderId, booking.promoterId ?? undefined)
  const covers = await ctx.tx
    .selectFrom('nightlife.doorBill')
    .select(['entryId', 'orderId'])
    .where('eventId', '=', eventId)
    .where('entryId', 'is not', null)
    .execute()
  for (const cover of covers) credit(cover.orderId, ofEntry.get(cover.entryId as string))
  const wristbands = [...ofWristband.keys()]
  if (wristbands.length > 0) {
    const tabs = await ctx.tx
      .selectFrom('nightlife.tab')
      .select(['orderId', 'wristband', 'openedAt'])
      .where('branchId', '=', ctx.branch)
      .where('wristband', 'in', wristbands)
      .execute()
    for (const tab of tabs) {
      // A wristband number is used again another night.
      if (businessDay(new Date(tab.openedAt), closingHour) !== day) continue
      credit(tab.orderId, ofWristband.get(tab.wristband as string))
    }
    const uses = await ctx.tx
      .selectFrom('nightlife.creditUse')
      .select(['orderId', 'wristband'])
      .where('eventId', '=', eventId)
      .where('wristband', 'in', wristbands)
      .execute()
    for (const use of uses) credit(use.orderId, ofWristband.get(use.wristband))
  }

  const spent = new Map<string, number>()
  for (const [orderId, promoter] of bills) {
    const { totals, status } = await orderView(ctx, orderId)
    if (status === 'cancelled') continue
    spent.set(promoter, (spent.get(promoter) ?? 0) + totals.netFils + totals.serviceChargeFils)
  }

  return promoters
    .map((p) => {
      const guests = came.get(p.id) ?? 0
      const spendFils = spent.get(p.id) ?? 0
      return {
        name: p.name,
        kind: p.kind as 'promoter' | 'host',
        listed: listed.filter((e) => e.promoterId === p.id).reduce((s, e) => s + 1 + e.plusOnes, 0),
        guests,
        spendFils,
        commissionFils: commission(p, guests, spendFils),
      }
    })
    .filter((p) => p.listed > 0 || p.guests > 0 || p.spendFils > 0)
}
