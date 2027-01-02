import type { Bag, Order } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { optionText, optionTextAr } from './tickets.ts'
import { CLOUD_KITCHEN, requireVenue } from './venue.ts'

/** Orders that leave in a bag. */
const PACKED = ['takeaway', 'own_delivery', 'aggregator', 'phone', 'web', 'kiosk', 'counter']

type Line = Bag['lines'][number]

export async function updateBag(
  ctx: Ctx,
  order: Order,
  brandOf: (menuItemId: string) => string | null,
): Promise<void> {
  if (!PACKED.includes(order.channel)) return
  const before = await ctx.tx
    .selectFrom('segments.bag')
    .select(['id', 'lines', 'status'])
    .where('orderId', '=', order.id)
    .forUpdate()
    .executeTakeFirst()
  if (before?.status === 'handed') return
  const checked = new Set(
    ((before?.lines ?? []) as unknown as Line[]).filter((l) => l.checked).map((l) => l.lineId),
  )
  const lines: Line[] = order.lines
    .filter((l) => l.state === 'sent')
    .map((l) => ({
      lineId: l.id,
      name: l.name,
      nameAr: l.nameAr,
      qty: l.qty,
      options: [optionText(l), l.note].filter(Boolean).join(' · '),
      optionsAr: [optionTextAr(l), l.note].filter(Boolean).join(' · '),
      brand: brandOf(l.menuItemId),
      checked: checked.has(l.id),
    }))
  if (lines.length === 0) {
    if (before) await ctx.tx.deleteFrom('segments.bag').where('id', '=', before.id).execute()
  } else if (before) {
    // Something new to put in: the bag is open again.
    const open = lines.some((l) => !l.checked)
    await ctx.tx
      .updateTable('segments.bag')
      .set({ lines: json(lines), ...(open ? { status: 'packing' as const } : {}) })
      .where('id', '=', before.id)
      .execute()
  } else {
    await ctx.tx
      .insertInto('segments.bag')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        orderId: order.id,
        orderNumber: order.number,
        channel: order.channel,
        customer: order.customerName,
        lines: json(lines),
        createdAt: ctx.now.toISOString(),
      })
      .execute()
  }
  await ctx.live('segments', { id: order.id })
}

export async function listBags(ctx: Ctx): Promise<Bag[]> {
  await requireVenue(ctx, CLOUD_KITCHEN)
  const rows = await ctx.tx
    .selectFrom('segments.bag')
    .select([
      'id',
      'orderId',
      'orderNumber',
      'channel',
      'customer',
      'status',
      'lines',
      'rider',
      'riderSince',
      'createdAt',
    ])
    .where('branchId', '=', ctx.branch)
    .where('status', '<>', 'handed')
    .where('createdAt', '>', new Date(ctx.now.getTime() - 24 * 3_600_000).toISOString())
    .orderBy('createdAt')
    .limit(100)
    .execute()
  return rows as unknown as Bag[]
}

async function lockBag(ctx: Ctx, id: string) {
  await requireVenue(ctx, CLOUD_KITCHEN)
  const bag = await ctx.tx
    .selectFrom('segments.bag')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!bag) throw notFound('Bag')
  return { ...bag, lines: bag.lines as unknown as Line[] }
}

export async function checkLine(ctx: Ctx, id: string, input: { lineId: string; checked: boolean }) {
  const bag = await lockBag(ctx, id)
  if (bag.status === 'handed') throw conflict('bag_gone', 'This bag has left')
  const lines = bag.lines.map((l) => (l.lineId === input.lineId ? { ...l, checked: input.checked } : l))
  await ctx.tx
    .updateTable('segments.bag')
    .set({ lines: json(lines), ...(input.checked ? {} : { status: 'packing' as const }) })
    .where('id', '=', id)
    .execute()
  await ctx.live('segments', { id })
  return { ok: true as const }
}

export async function riderWaiting(ctx: Ctx, id: string, input: { rider: string }) {
  const bag = await lockBag(ctx, id)
  if (bag.status === 'handed') throw conflict('bag_gone', 'This bag has left')
  await ctx.tx
    .updateTable('segments.bag')
    .set({ rider: input.rider, riderSince: bag.riderSince ?? ctx.now.toISOString() })
    .where('id', '=', id)
    .execute()
  await ctx.live('segments', { id })
  return { ok: true as const }
}

/** A bag is closed only with everything ticked, and handed over only when closed. */
export async function setBagStatus(ctx: Ctx, id: string, input: { status: 'ready' | 'handed' }) {
  const bag = await lockBag(ctx, id)
  if (bag.status === input.status) return { ok: true as const }
  if (bag.status === 'handed') throw conflict('bag_gone', 'This bag has left')
  if (input.status === 'ready' && bag.lines.some((l) => !l.checked)) {
    throw conflict('bag_incomplete', 'Tick every item before closing the bag')
  }
  if (input.status === 'handed' && bag.status !== 'ready') {
    throw conflict('bag_incomplete', 'Tick every item before closing the bag')
  }
  await ctx.tx
    .updateTable('segments.bag')
    .set({ status: input.status, handedAt: input.status === 'handed' ? ctx.now.toISOString() : null })
    .where('id', '=', id)
    .execute()
  await ctx.audit(`segments.bag_${input.status}`, {
    entity: 'order',
    entityId: bag.orderId,
    details: { number: bag.orderNumber, rider: bag.rider },
  })
  await ctx.live('segments', { id })
  return { ok: true as const }
}
