import type { SupplierWatch } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { priceOfPacks } from '../domain/amounts.ts'
import { fillBp, type Served, score } from '../domain/supplier-watch.ts'

const WINDOW_DAYS = 90

/** Each active supplier over the last three months, the weakest first. */
export async function supplierWatch(ctx: Ctx): Promise<SupplierWatch[]> {
  const today = localDate(ctx.now)
  const since = addDays(today, -WINDOW_DAYS)
  const suppliers = await ctx.tx
    .selectFrom('purchasing.supplier')
    .select(['id', 'name', 'nameAr', 'phone', 'email'])
    .where('status', '=', 'active')
    .execute()
  const orders = await ctx.tx
    .selectFrom('purchasing.order')
    .select(['id', 'supplierId', 'status', 'expectedOn', 'number'])
    .where('status', 'in', ['approved', 'sent', 'partly_received', 'received'])
    .where('createdAt', '>=', since)
    .execute()
  const ordered = orders.length
    ? await ctx.tx
        .selectFrom('purchasing.orderLine')
        .select(['id', 'orderId', 'packs', 'priceFils'])
        .where(
          'orderId',
          'in',
          orders.map((o) => o.id),
        )
        .execute()
    : []
  const receipts = await ctx.tx
    .selectFrom('purchasing.receipt')
    .select(['id', 'supplierId', 'orderId', 'receivedOn'])
    .where('receivedOn', '>=', since)
    .execute()
  const received = receipts.length
    ? await ctx.tx
        .selectFrom('purchasing.receiptLine')
        .select(['receiptId', 'orderLineId', 'packs', 'refusedPacks'])
        .where(
          'receiptId',
          'in',
          receipts.map((r) => r.id),
        )
        .execute()
    : []
  const prices = await ctx.tx
    .selectFrom('purchasing.price')
    .select(['supplierId', 'ingredientId', 'packName', 'packQty', 'priceFils', 'validFrom'])
    .orderBy('recordedAt')
    .execute()

  const arrivedOf = new Map<string, number>()
  for (const l of received) {
    if (l.orderLineId) arrivedOf.set(l.orderLineId, (arrivedOf.get(l.orderLineId) ?? 0) + l.packs)
  }
  const orderById = new Map(orders.map((o) => [o.id, o]))
  const delivered = new Set(receipts.flatMap((r) => r.orderId ?? []))
  const linesOf = Map.groupBy(ordered, (l) => l.orderId)

  return suppliers
    .map((s) => {
      // Due: wanted by a day that has passed, or answered with a delivery already.
      const due = orders.filter(
        (o) =>
          o.supplierId === s.id && (delivered.has(o.id) || (o.expectedOn !== null && o.expectedOn < today)),
      )
      let dueFils = 0
      let arrivedFils = 0
      for (const line of due.flatMap((o) => linesOf.get(o.id) ?? [])) {
        dueFils += priceOfPacks(line.priceFils, line.packs)
        arrivedFils += priceOfPacks(line.priceFils, Math.min(line.packs, arrivedOf.get(line.id) ?? 0))
      }
      const own = receipts.filter((r) => r.supplierId === s.id)
      const wanted = own.flatMap((r) => {
        const on = r.orderId ? orderById.get(r.orderId)?.expectedOn : null
        return on ? [{ on, late: r.receivedOn > on }] : []
      })
      const overdue = due.filter((o) => !delivered.has(o.id) && o.status !== 'received')
      const ids = new Set(own.map((r) => r.id))
      const lines = received.filter((l) => ids.has(l.receiptId))
      const rises = [
        ...Map.groupBy(
          prices.filter((p) => p.supplierId === s.id),
          (p) => `${p.ingredientId}:${p.packName}`,
        ).values(),
      ].flatMap((history) => {
        const now = history.at(-1)
        // What it cost when the window began, or the first price of it if it is newer than that.
        const then = history.filter((p) => p.validFrom < since).at(-1) ?? history[0]
        if (!now || !then || now === then) return []
        const per = (p: typeof now) => p.priceFils / p.packQty
        return per(then) > 0 ? [Math.round((per(now) / per(then) - 1) * 10_000)] : []
      })
      const served: Served = {
        dueFils,
        arrivedFils,
        dated: wanted.length + overdue.length,
        late: wanted.filter((w) => w.late).length + overdue.length,
        lines: lines.length,
        refused: lines.filter((l) => l.refusedPacks > 0).length,
        priceRiseBp: rises.length ? Math.round(rises.reduce((a, b) => a + b, 0) / rises.length) : null,
      }
      return {
        supplierId: s.id,
        name: s.name,
        nameAr: s.nameAr,
        phone: s.phone,
        deliveries: own.length,
        fillBp: fillBp(served),
        late: served.late,
        dated: served.dated,
        refused: served.refused,
        priceRiseBp: served.priceRiseBp,
        overdueOrders: overdue.map((o) => o.number),
        score: score(served),
      }
    })
    .toSorted((a, b) => (a.score ?? 101) - (b.score ?? 101) || a.name.localeCompare(b.name))
}
