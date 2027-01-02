import { sql } from 'kysely'
import { SYSTEM_ACTOR } from '../../../../platform/actor.ts'
import { Ctx } from '../../../../platform/context.ts'
import { AppError } from '../../../../platform/errors.ts'
import { guestContact } from '../../../guests/index.ts'
import { openAt, pace } from '../../domain/guest.ts'
import type { PastLine } from '../../domain/usual.ts'
import { kitchenFull } from '../pace.ts'
import { loadState, sumTotals } from '../state.ts'
import { guestBase } from '../web-address.ts'
import { guestPass, linkToken } from './links.ts'
import { menuFor } from './menu.ts'
import { pastVisits } from './past.ts'
import { sendGuestOrder } from './send.ts'
import { shopSettings } from './shop.ts'

/**
 * Ordering from a chat message. Nothing here reads what a guest writes: the inbox decides what was asked, this places
 * it through the same door as the online shop, with every rule of the shop.
 */

const HOURS_A_LINK_KNOWS_THEM = 2

/** The shop's address, which knows the guest when we do. Null: there is no shop to send them to. */
export async function shopLink(ctx: Ctx, guestId: string | null): Promise<string | null> {
  if (!(await shopSettings(ctx)).enabled) return null
  const base = `${await guestBase(ctx)}/order/${ctx.branch}`
  return guestId ? `${base}?k=${await guestPass(ctx, guestId, HOURS_A_LINK_KNOWS_THEM * 60)}` : base
}

export interface LastOrder {
  lines: PastLine[]
  way: { kind: 'pickup' } | { kind: 'delivery'; zone: string; address: string }
}

/** What they had last time, when all of it can be had again from the shop. */
export async function lastOrder(ctx: Ctx, guestId: string): Promise<LastOrder | null> {
  const [last] = await pastVisits(ctx, guestId)
  if (!last) return null
  const menu = new Map((await menuFor(ctx, 'shop')).items.map((i) => [i.id, i]))
  const there = (id: string) => {
    const item = menu.get(id)
    return item !== undefined && !item.soldOut && !item.askStaff
  }
  if (!last.lines.every((l) => there(l.menuItemId) && l.choices.every((c) => there(c.menuItemId))))
    return null
  const order = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select('address')
    .where('id', '=', last.orderId)
    .executeTakeFirstOrThrow()
  const shop = await shopSettings(ctx)
  const zone = shop.delivery ? shop.zones.find((z) => order.address?.startsWith(`${z.name}: `)) : undefined
  return {
    lines: [...last.lines],
    way:
      zone && order.address
        ? { kind: 'delivery', zone: zone.name, address: order.address.slice(zone.name.length + 2) }
        : { kind: 'pickup' },
  }
}

export interface Placed {
  orderNumber: number
  totalFils: number
  /** The names on the order, for reading back. */
  dishes: { name: string; nameAr: string | null; qty: number }[]
  minutes: number
  /** Set when it must be paid before it is made. */
  payLink: string | null
}

async function place(ctx: Ctx, guestId: string, phone: string, last: LastOrder): Promise<Placed> {
  const shop = await shopSettings(ctx)
  // Asked in a chat there is no "later": outside the hours nothing is taken.
  if (!openAt(shop, ctx.now)) throw new AppError(409, 'shop_closed', 'We are closed now')
  const guest = await guestContact(ctx, { id: guestId })
  const visitId = ctx.newId()
  const asGuest = new Ctx({
    tx: ctx.tx,
    companyId: ctx.companyId,
    branchId: ctx.branch,
    now: ctx.now,
    services: ctx.services,
    actor: {
      ...SYSTEM_ACTOR,
      kind: 'guest',
      id: visitId,
      name: 'Guest',
      data: {
        branchId: ctx.branch,
        place: 'shop',
        tableId: null,
        areaId: null,
        tableName: null,
        path: `/order/${ctx.branch}`,
        startedAt: ctx.now.toISOString(),
        guestId,
      },
    },
  })
  const name = guest?.name.trim() || phone
  const sent = await sendGuestOrder(asGuest, {
    lines: last.lines.map(({ choices, ...l }) => ({
      ...l,
      ...(choices.length ? { choices } : {}),
      confirmAllergy: false,
    })),
    healthConsent: false,
    fulfilment: { at: null, name, phone, zone: null, address: null, location: null, ...last.way },
  })
  const order = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .innerJoin('ordering.guestVisit', 'ordering.guestVisit.orderId', 'ordering.guestOrder.id')
    .selectAll('ordering.guestOrder')
    .where('ordering.guestVisit.id', '=', visitId)
    .executeTakeFirstOrThrow()
  const state = await loadState(ctx, order)
  return {
    orderNumber: sent.orderNumber,
    totalFils: sumTotals(state.checks).totalFils,
    dishes: state.lines
      .filter((l) => l.chargeable)
      .map((l) => ({ name: l.name, nameAr: l.nameAr, qty: l.qty })),
    minutes: pace(shop, shop.busy || (await kitchenFull(ctx))).leadMinutes,
    payLink: sent.payBy ? `${await guestBase(ctx)}/bill/${await linkToken(ctx, 'bill', order.id)}` : null,
  }
}

/** What the order would be, without placing it: the shop's own rules answer, and everything is undone. */
export async function previewOrder(
  ctx: Ctx,
  guestId: string,
  phone: string,
  last: LastOrder,
): Promise<Placed> {
  await sql`savepoint preview`.execute(ctx.tx)
  try {
    return await place(ctx, guestId, phone, last)
  } finally {
    await sql`rollback to savepoint preview`.execute(ctx.tx)
  }
}

/**
 * Places it, if it still costs what the guest agreed to. A refusal of the shop, such as an allergy or closed doors,
 * leaves nothing behind.
 */
export async function orderAgain(
  ctx: Ctx,
  guestId: string,
  phone: string,
  last: LastOrder,
  agreedFils: number,
): Promise<Placed> {
  await sql`savepoint again`.execute(ctx.tx)
  try {
    const placed = await place(ctx, guestId, phone, last)
    if (placed.totalFils !== agreedFils) throw new AppError(409, 'price_changed', 'A price changed')
    await sql`release savepoint again`.execute(ctx.tx)
    return placed
  } catch (error) {
    await sql`rollback to savepoint again`.execute(ctx.tx)
    throw error
  }
}
