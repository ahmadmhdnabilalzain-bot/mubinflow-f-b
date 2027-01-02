import type { PurchaseRequest, RequestInput } from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { ingredientIndex } from '../../stock/index.ts'
import { packsFor } from '../domain/amounts.ts'
import { cheapestOffers, createOrder } from './orders.ts'

type Line = { ingredientId: string; qty: number }
const SHOWN = 50

async function buyable(ctx: Ctx) {
  return (await ingredientIndex(ctx)).filter((i) => i.status === 'active' && i.kind === 'bought')
}

/** What was asked for lately, and what can be asked for. Carries no prices: the kitchen sees this. */
export async function listRequests(ctx: Ctx) {
  const rows = await ctx.tx
    .selectFrom('purchasing.request')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .orderBy('createdAt', 'desc')
    .orderBy('id', 'desc')
    .limit(SHOWN)
    .execute()
  const ids = rows.flatMap((r) => (r.lines as unknown as Line[]).map((l) => l.ingredientId))
  const named = new Map((await ingredientIndex(ctx, [...new Set(ids)])).map((i) => [i.id, i]))
  const requests: PurchaseRequest[] = rows.map((r) => ({
    id: r.id,
    createdAt: r.createdAt,
    by: r.requestedByName,
    answeredBy: r.answeredByName,
    status: r.status as PurchaseRequest['status'],
    note: r.note,
    reason: r.reason,
    orderNumbers: r.orderNumbers,
    lines: (r.lines as unknown as Line[]).flatMap((l) => {
      const i = named.get(l.ingredientId)
      return i ? [{ ...l, name: i.name, nameAr: i.nameAr, baseUnit: i.baseUnit }] : []
    }),
  }))
  return {
    requests,
    ingredients: (await buyable(ctx)).map((i) => ({
      id: i.id,
      name: i.name,
      nameAr: i.nameAr,
      baseUnit: i.baseUnit,
    })),
  }
}

export async function createRequest(ctx: Ctx, input: z.output<typeof RequestInput>) {
  const known = new Set((await buyable(ctx)).map((i) => i.id))
  if (input.lines.some((l) => !known.has(l.ingredientId))) throw notFound('Ingredient')
  const id = ctx.newId()
  await ctx.tx
    .insertInto('purchasing.request')
    .values({
      id,
      companyId: ctx.companyId,
      createdAt: ctx.now.toISOString(),
      branchId: ctx.branch,
      requestedByName: ctx.actor.name,
      note: input.note ?? null,
      lines: json(input.lines),
    })
    .execute()
  await ctx.notify({
    kind: 'purchasing.request_made',
    params: { by: ctx.actor.name, count: input.lines.length },
    link: '/purchasing/requests',
    permission: 'purchasing.order',
    dedupeKey: `purchasing.request:${id}`,
  })
  await ctx.audit('purchasing.request_made', { entity: 'request', entityId: id })
  await ctx.live('purchasing')
  return { ok: true as const }
}

async function openRequest(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .selectFrom('purchasing.request')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Request')
  if (row.status !== 'open') throw conflict('request_answered', 'This request was already answered')
  return row
}

export async function declineRequest(ctx: Ctx, id: string, reason: string) {
  await openRequest(ctx, id)
  await ctx.tx
    .updateTable('purchasing.request')
    .set({ status: 'declined', reason, answeredByName: ctx.actor.name })
    .where('id', '=', id)
    .execute()
  await ctx.audit('purchasing.request_declined', { entity: 'request', entityId: id, details: { reason } })
  await ctx.live('purchasing')
  return { ok: true as const }
}

/** One order for each supplier who is cheapest for something asked for, in whole packs. */
export async function orderRequest(ctx: Ctx, id: string) {
  const row = await openRequest(ctx, id)
  const asked = row.lines as unknown as Line[]
  const offers = await cheapestOffers(
    ctx,
    asked.map((l) => l.ingredientId),
  )
  const unpriced = asked.filter((l) => !offers.get(l.ingredientId)?.[0])
  if (unpriced.length > 0) {
    const names = (
      await ingredientIndex(
        ctx,
        unpriced.map((l) => l.ingredientId),
      )
    ).map((i) => i.name)
    throw invalid('request_no_price', `Add a supplier price first: ${names.join(', ')}`, {
      names: names.join(', '),
    })
  }
  const bySupplier = Map.groupBy(asked, (l) => offers.get(l.ingredientId)?.[0]?.supplierId ?? '')
  const numbers: number[] = []
  for (const [supplierId, lines] of bySupplier) {
    const order = await createOrder(ctx, {
      supplierId,
      note: row.note,
      lines: lines.map((l) => {
        const offer = offers.get(l.ingredientId)?.[0]
        return {
          ingredientId: l.ingredientId,
          packName: offer?.packName ?? '',
          packQty: offer?.packQty ?? 1,
          priceFils: offer?.priceFils ?? 0,
          packs: packsFor(l.qty, offer?.packQty ?? 1),
        }
      }),
    })
    numbers.push(order.number)
  }
  await ctx.tx
    .updateTable('purchasing.request')
    .set({ status: 'ordered', orderNumbers: numbers, answeredByName: ctx.actor.name })
    .where('id', '=', id)
    .execute()
  await ctx.audit('purchasing.request_ordered', { entity: 'request', entityId: id, details: { numbers } })
  await ctx.live('purchasing')
  return { orderNumbers: numbers }
}
