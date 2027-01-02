/**
 * A guest says what they are allergic to when the food is already on its way. It goes to the order at once: open
 * tickets warn again and wait for the cook, the waiters are told, and what may already be on the table is named.
 */
import type { Allergen, BodyOf, GuestAllergiesTold, guestOrderingApi } from '@mubinflow/contracts'
import type { Ctx } from '../../../../platform/context.ts'
import { tellFloor } from '../guest-news.ts'
import { warnKitchen } from '../kitchen.ts'
import { touched } from '../shared.ts'
import { assertInCharge, lockOrder } from '../state.ts'
import { noteStated } from '../stated-allergies.ts'
import { lockVisit, standing, visitData } from './visit.ts'

type Input = BodyOf<typeof guestOrderingApi.allergies>
type Served = GuestAllergiesTold['served']

/** How long after its bill was paid an order can still have food on the way. */
const STILL_EATING_MS = 3 * 3_600_000

/** Dishes already with the guest that hold what they named. */
async function servedWith(ctx: Ctx, orderId: string, allergies: readonly Allergen[]): Promise<Served> {
  const lines = await ctx.tx
    .selectFrom('ordering.orderLine as l')
    .leftJoin('ordering.ticketLine as tl', (join) =>
      join.onRef('tl.lineId', '=', 'l.id').on('tl.cancelledAt', 'is', null),
    )
    .leftJoin('ordering.ticket as t', 't.id', 'tl.ticketId')
    .select(['l.id', 'l.name', 'l.nameAr', 'l.allergens', 't.state'])
    .where('l.orderId', '=', orderId)
    .where('l.state', '=', 'sent')
    .orderBy('l.position')
    .execute()
  const served = Map.groupBy(
    lines.filter((l) => l.allergens.some((a) => allergies.includes(a as Allergen))),
    (l) => l.id,
  )
  return [...served.values()].flatMap((parts) => {
    // A dish made in no kitchen has no ticket: it went straight to them.
    if (!parts.every((p) => p.state === null || p.state === 'served')) return []
    const [line] = parts
    return line ? [{ name: line.name, nameAr: line.nameAr }] : []
  })
}

async function addTo(ctx: Ctx, orderId: string, input: Input, remembered: boolean): Promise<Served | null> {
  const order = await lockOrder(ctx, orderId)
  const paidLongAgo =
    order.closedAt !== null && ctx.now.getTime() - new Date(order.closedAt).getTime() > STILL_EATING_MS
  if (order.status === 'cancelled' || paidLongAgo) return null
  const served = await servedWith(ctx, orderId, input.allergies)
  const fresh = input.allergies.filter((a) => !order.allergies.includes(a))
  if (fresh.length === 0) return served
  // Somebody who asked to be remembered keeps it; for anybody else it is for this visit.
  if (!remembered) await noteStated(ctx, order, input.allergies)
  const allergies = [...order.allergies, ...fresh]
  await ctx.tx.updateTable('ordering.guestOrder').set({ allergies }).where('id', '=', orderId).execute()
  await ctx.audit('ordering.allergies_set', {
    entity: 'order',
    entityId: orderId,
    details: { number: order.number, allergens: allergies },
  })
  await warnKitchen(ctx, orderId)
  await tellFloor(ctx, orderId)
  await ctx.notify({
    kind: served.length ? 'ordering.guest_allergy_served' : 'ordering.guest_allergy',
    permission: 'ordering.take_orders',
    severity: served.length ? 'critical' : 'warning',
    params: { number: order.number, dishes: served.map((d) => d.name).join(', ') },
    link: `/pos/order/${orderId}`,
    dedupeKey: `ordering.guest_allergy:${orderId}:${allergies.toSorted().join()}`,
  })
  if (order.status === 'open') await touched(ctx, orderId)
  else await ctx.live('ordering', { id: orderId })
  return served
}

export async function sayAllergies(ctx: Ctx, input: Input): Promise<GuestAllergiesTold> {
  await assertInCharge(ctx)
  const data = visitData(ctx)
  const visit = await lockVisit(ctx)
  if (data.tableId) await ctx.lock(`ordering.table:${data.tableId}`)
  const at = await standing(ctx, visit)
  // Their own order, and the one their table is on now. After they left, the table belongs to somebody else.
  const ids = [...new Set([visit.orderId, at.over ? null : at.orderId])].filter((id) => id !== null)
  const reached: Served[] = []
  for (const id of ids) {
    const served = await addTo(ctx, id, input, visit.guestId !== null)
    if (served) reached.push(served)
  }
  return { told: reached.length > 0, served: reached.flat() }
}
