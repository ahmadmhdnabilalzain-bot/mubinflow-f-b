import {
  MAX_PER_ORDER,
  type TicketOrderInput,
  type TicketPage,
  type TicketStatus,
} from '@mubinflow/contracts'
import { computeTax, normalisePhone } from '@mubinflow/core'
import type { z } from 'zod'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../platform/http.ts'
import { eventPermitNumbers } from '../../compliance/index.ts'
import { getBranch, listBrands } from '../../identity/index.ts'
import { checkForPayment, countAwaitingPayment, payOrderBy } from '../../ordering/index.ts'
import { onlinePaymentsOn, startOnlinePayment } from '../../payments/index.ts'
import { feeProfile } from '../../tax/index.ts'
import { eventRow, minimumAge, openBill, tradingDay } from './shared.ts'
import { ticketCode } from './ticket-code.ts'
import { takenByTier, takenInAll, tiersOf } from './ticket-sale.ts'

/* Tickets a guest buys from the venue's page: held while they pay, given up when they do not. */

/** A little longer than a payment page stays open. */
const PAY_MINUTES = 35
/** Unpaid orders one phone number can hold, and all guests of a branch together, so nobody empties a night. */
const MAX_WAITING = 2
const MAX_WAITING_ALL = 20

/** Runs for a guest in the company that owns the branch. A branch that sells nothing looks like no page at all. */
async function forGuest<T>(ctx: PublicCtx, branchId: string, work: (c: Ctx) => Promise<T>): Promise<T> {
  const row = await withSystem(ctx.services.db, (tx) =>
    tx
      .selectFrom('nightlife.event')
      .select('companyId')
      .where('branchId', '=', branchId)
      .where('online', '=', true)
      .executeTakeFirst(),
  )
  if (!row) throw notFound('Ticket page')
  const actor = { ...SYSTEM_ACTOR, kind: 'guest' as const, name: 'Online tickets' }
  return runAs(ctx.services, { companyId: row.companyId, branchId, actor }, work)
}

async function openPage(ctx: Ctx) {
  const branch = await getBranch(ctx, ctx.branch)
  if (branch.status !== 'active' || !(await onlinePaymentsOn(ctx))) throw notFound('Ticket page')
  return branch
}

const onSale = async (ctx: Ctx) =>
  ctx.tx
    .selectFrom('nightlife.event')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('online', '=', true)
    .where('status', '=', 'published')
    .where('businessDate', '>=', await tradingDay(ctx))
    .orderBy('businessDate')
    .orderBy('doorsAt')
    .limit(30)
    .execute()

export function ticketPage(ctx: PublicCtx, branchId: string): Promise<TicketPage> {
  return forGuest(ctx, branchId, async (c) => {
    const branch = await openPage(c)
    const [brand] = await listBrands(c)
    // A guest is shown what they will pay: charges and VAT in, as on the bill.
    const charges = await feeProfile(c, { channel: 'counter' })
    const pays = (fils: number) =>
      computeTax([{ id: 'one', amountFils: fils, vatCategory: 'S', chargeable: true }], charges).totalFils
    const events: TicketPage['events'] = []
    const permits = await eventPermitNumbers(c)
    for (const event of await onSale(c)) {
      const taken = await takenByTier(c, event.id)
      const room = Math.max(0, event.capacity - takenInAll(taken))
      events.push({
        id: event.id,
        date: event.businessDate,
        name: event.name,
        nameAr: event.nameAr,
        doorsAt: event.doorsAt,
        minAge: await minimumAge(c, event.businessDate),
        permitNumber: permits.get(event.name.toLowerCase()) ?? null,
        tiers: (await tiersOf(c, event.id)).map((tier) => ({
          id: tier.id,
          name: tier.name,
          nameAr: tier.nameAr,
          priceFils: pays(Number(tier.priceFils)),
          // How many are left beyond one order is the venue's business.
          left: Math.max(0, Math.min(MAX_PER_ORDER, tier.places - (taken.get(tier.id) ?? 0), room)),
        })),
      })
    }
    return {
      venueName: brand?.name ?? branch.name,
      venueNameAr: brand?.nameAr ?? null,
      branchName: branch.name,
      branchNameAr: branch.nameAr,
      brand: { logoFileId: brand?.logoFileId ?? null, color: brand?.color ?? null },
      events,
    }
  })
}

const orderOf = (ctx: Ctx, requestId: string) =>
  ctx.tx
    .selectFrom('nightlife.listEntry as e')
    .innerJoin('nightlife.doorBill as b', 'b.entryId', 'e.id')
    .select(['e.phone', 'e.status', 'b.checkId', 'b.paidAt'])
    .where('e.branchId', '=', ctx.branch)
    .where('e.requestId', '=', requestId)
    .executeTakeFirst()

async function refuseHoarding(ctx: Ctx, phone: string): Promise<void> {
  const waiting = await ctx.tx
    .selectFrom('nightlife.doorBill as b')
    .innerJoin('nightlife.listEntry as e', 'e.id', 'b.entryId')
    .select(['b.orderId', 'e.phone'])
    .where('b.branchId', '=', ctx.branch)
    .where('b.paidAt', 'is', null)
    .where('e.requestId', 'is not', null)
    .where('e.status', '=', 'listed')
    .execute()
  if (waiting.filter((w) => w.phone === phone).length >= MAX_WAITING) {
    throw conflict('pay_the_others', 'Pay for your other order first')
  }
  const unpaid = await countAwaitingPayment(
    ctx,
    waiting.map((w) => w.orderId),
  )
  if (unpaid >= MAX_WAITING_ALL) {
    throw conflict('too_many_unpaid', 'Many orders are waiting to be paid. Try again in a little while')
  }
}

/** Holds the places and opens the bill. */
async function hold(ctx: Ctx, input: z.output<typeof TicketOrderInput>, phone: string): Promise<void> {
  const event = await eventRow(ctx, input.eventId)
  if (!event.online || event.status !== 'published' || event.businessDate < (await tradingDay(ctx))) {
    throw conflict('sale_closed', 'Tickets for this night are not on sale')
  }
  const tier = (await tiersOf(ctx, event.id)).find((t) => t.id === input.tierId)
  if (!tier) throw notFound('Ticket')
  const taken = await takenByTier(ctx, event.id)
  const left = Math.min(tier.places - (taken.get(tier.id) ?? 0), event.capacity - takenInAll(taken))
  if (input.people > left) {
    throw conflict('sold_out', 'There are not that many tickets left', { left: Math.max(0, left) })
  }
  const id = ctx.newId()
  await ctx.tx
    .insertInto('nightlife.listEntry')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      eventId: event.id,
      kind: 'ticket',
      name: input.name,
      phone,
      plusOnes: input.people - 1,
      tierId: tier.id,
      requestId: input.requestId,
      createdAt: ctx.now.toISOString(),
    })
    .execute()
  const bill = await openBill(ctx, input.name, input.people, Number(tier.priceFils))
  await payOrderBy(ctx, bill.orderId, new Date(ctx.now.getTime() + PAY_MINUTES * 60_000).toISOString())
  await ctx.tx
    .insertInto('nightlife.doorBill')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      eventId: event.id,
      entryId: id,
      kind: 'ticket',
      orderId: bill.orderId,
      checkId: bill.checkId,
      name: input.name,
      people: input.people,
      amountFils: bill.amountFils,
      createdAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('nightlife.tickets_held', {
    entity: 'event',
    entityId: event.id,
    details: { people: input.people },
  })
  await ctx.live('nightlife', { id: event.id })
}

export function buyTickets(ctx: PublicCtx, branchId: string, input: z.output<typeof TicketOrderInput>) {
  return forGuest(ctx, branchId, async (c) => {
    await openPage(c)
    const phone = normalisePhone(input.phone)
    if (!phone) throw invalid('bad_phone', 'Enter a mobile number')
    // One buyer at a time for a night, so that the last place goes once.
    await c.lock(`nightlife.tickets:${input.eventId}`)
    if (!(await orderOf(c, input.requestId))) {
      await c.lock(`nightlife.tickets_phone:${phone}`)
      await refuseHoarding(c, phone)
      await hold(c, input, phone)
    }
    const order = await orderOf(c, input.requestId)
    // Somebody else's order id: say nothing about it.
    if (!order || order.phone !== phone || order.status !== 'listed') throw notFound('Order')
    if (order.paidAt !== null) throw conflict('check_paid', 'This is already paid')
    const check = await checkForPayment(c, order.checkId)
    if (!check) throw notFound('Check')
    const { payUrl } = await startOnlinePayment(c, {
      purpose: 'check',
      checkId: order.checkId,
      reference: input.requestId,
      amountFils: check.openFils,
      tipFils: 0,
      returnPath: `/tickets/${branchId}?order=${input.requestId}`,
      language: input.language,
    })
    return { payUrl }
  })
}

export function ticketStatus(ctx: PublicCtx, branchId: string, requestId: string): Promise<TicketStatus> {
  return forGuest(ctx, branchId, async (c) => {
    const row = await c.tx
      .selectFrom('nightlife.listEntry as e')
      .innerJoin('nightlife.event as n', 'n.id', 'e.eventId')
      .innerJoin('nightlife.ticketTier as t', 't.id', 'e.tierId')
      .leftJoin('nightlife.doorBill as b', 'b.entryId', 'e.id')
      .select([
        'e.id',
        'e.name',
        'e.plusOnes',
        'e.status',
        'b.paidAt',
        'n.businessDate',
        'n.doorsAt',
        'n.name as eventName',
        'n.nameAr as eventNameAr',
        't.name as tierName',
        't.nameAr as tierNameAr',
      ])
      .where('e.branchId', '=', c.branch)
      .where('e.requestId', '=', requestId)
      .executeTakeFirst()
    if (!row) throw notFound('Order')
    const status = row.status === 'cancelled' ? 'cancelled' : row.paidAt ? 'paid' : 'waiting'
    return {
      status,
      name: row.name,
      people: 1 + row.plusOnes,
      date: row.businessDate,
      doorsAt: row.doorsAt,
      eventName: row.eventName,
      eventNameAr: row.eventNameAr,
      tierName: row.tierName,
      tierNameAr: row.tierNameAr,
      code: status === 'paid' ? await ticketCode(c, row.id) : null,
    }
  })
}

/** Whether this branch has a night with tickets on sale online. */
export async function ticketsOffered(ctx: Ctx): Promise<boolean> {
  const branch = await getBranch(ctx, ctx.branch)
  if (branch.status !== 'active' || !(await onlinePaymentsOn(ctx))) return false
  return (await onSale(ctx)).length > 0
}
