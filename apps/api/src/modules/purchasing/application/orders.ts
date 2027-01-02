import {
  BuyingSettings,
  type BuyingSettingsChange,
  type OrderInput,
  type OrderSuggestion,
  type PurchaseOrder,
} from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { supplierApprovalBlocks, supplierLicence } from '@mubinflow/uae-rules'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { askIfSaved, mayRepeat, savedSince } from '../../../platform/sent-again.ts'
import { getBranch, getCompany } from '../../identity/index.ts'
import { ingredientIndex, recentUse, stockList } from '../../stock/index.ts'
import { packsFor, priceOfPacks, qtyOf } from '../domain/amounts.ts'
import { bannedGoods } from './banned.ts'
import { preferences } from './preferences.ts'
import { sendsOf } from './sending.ts'
import { getSupplier, listSuppliers } from './suppliers.ts'

const SETTINGS_KEY = 'purchasing.settings'
export const buyingSettings = (ctx: Ctx) =>
  ctx.setting(SETTINGS_KEY, BuyingSettings, BuyingSettings.parse({ approvalAboveFils: null }))
export async function saveBuyingSettings(ctx: Ctx, change: z.output<typeof BuyingSettingsChange>) {
  await ctx.lock('purchasing.settings')
  const before = await buyingSettings(ctx)
  const next = {
    approvalAboveFils:
      change.approvalAboveFils === undefined ? before.approvalAboveFils : change.approvalAboveFils,
    billAboveOrderPercent:
      change.billAboveOrderPercent === undefined
        ? before.billAboveOrderPercent
        : change.billAboveOrderPercent,
    holidayPercent: change.holidayPercent ?? before.holidayPercent,
    ramadanPercent: change.ramadanPercent ?? before.ramadanPercent,
  }
  await ctx.saveSetting(SETTINGS_KEY, next, null)
  await ctx.audit('purchasing.settings_saved', { details: next })
  return next
}

export async function listOrders(ctx: Ctx, id?: string): Promise<PurchaseOrder[]> {
  let query = ctx.tx
    .selectFrom('purchasing.order as o')
    .innerJoin('purchasing.supplier as s', 's.id', 'o.supplierId')
    .select([
      'o.id',
      'o.number',
      'o.supplierId',
      's.name as supplierName',
      's.nameAr as supplierNameAr',
      'o.status',
      'o.createdAt',
      'o.expectedOn',
      'o.note',
      'o.totalFils',
    ])
    .where('o.branchId', '=', ctx.branch)
    .orderBy('o.createdAt', 'desc')
    .orderBy('o.number', 'desc')
    .limit(100)
  if (id) query = query.where('o.id', '=', id)
  const orders = await query.execute()
  if (orders.length === 0) return []
  const ids = orders.map((o) => o.id)
  const lines = await ctx.tx
    .selectFrom('purchasing.orderLine')
    .selectAll()
    .where('orderId', 'in', ids)
    .orderBy('position')
    .execute()
  const received = await ctx.tx
    .selectFrom('purchasing.receiptLine')
    .select(['orderLineId', 'ingredientId', 'ingredientName', 'ingredientNameAr', 'packQty', 'packs'])
    .where(
      'orderLineId',
      'in',
      lines.map((l) => l.id),
    )
    .execute()
  const receivedOf = Map.groupBy(received, (r) => r.orderLineId)
  const linesOf = Map.groupBy(lines, (l) => l.orderId)
  const sends = await sendsOf(ctx, ids)
  return orders.map((o) => ({
    ...o,
    status: o.status as PurchaseOrder['status'],
    sends: sends.get(o.id) ?? [],
    lines: (linesOf.get(o.id) ?? []).map((l) => ({
      id: l.id,
      ingredientId: l.ingredientId,
      ingredientName: l.ingredientName,
      ingredientNameAr: l.ingredientNameAr,
      packName: l.packName,
      packQty: l.packQty,
      packs: l.packs,
      priceFils: l.priceFils,
      receivedQty: (receivedOf.get(l.id) ?? []).reduce((s, r) => s + qtyOf(r.packQty, r.packs), 0),
      substitutes: (receivedOf.get(l.id) ?? [])
        .filter((r) => r.ingredientId !== l.ingredientId && r.packs > 0)
        .map((r) => ({
          name: r.ingredientName,
          nameAr: r.ingredientNameAr,
          qty: qtyOf(r.packQty, r.packs),
        })),
    })),
  }))
}

export async function getOrder(ctx: Ctx, id: string) {
  const [order] = await listOrders(ctx, id)
  if (!order) throw notFound('Order')
  const branch = await getBranch(ctx)
  const company = await getCompany(ctx)
  return {
    ...order,
    supplier: await getSupplier(ctx, order.supplierId),
    branchName: branch.name,
    companyName: company.name,
  }
}

/** What an order asks for in one line, to tell whether another is equal. */
const goodsOf = (lines: readonly { ingredientId: string; packName: string; packs: number }[]) =>
  lines
    .map((l) => [l.ingredientId, l.packName, l.packs].join(' '))
    .sort()
    .join()

/** Asks when an equal order of the last minutes is news to the screen that sends. */
async function askAboutEqual(ctx: Ctx, input: z.output<typeof OrderInput>) {
  if (!mayRepeat(input)) return
  const recent = await ctx.tx
    .selectFrom('purchasing.order')
    .select(['id', 'sendingKey', 'createdAt as at', 'sentByName as by'])
    .where('branchId', '=', ctx.branch)
    .where('supplierId', '=', input.supplierId)
    .where('status', '!=', 'cancelled')
    .where('createdAt', '>=', savedSince(ctx))
    .orderBy('createdAt', 'desc')
    .execute()
  if (recent.length === 0) return
  const lines = await ctx.tx
    .selectFrom('purchasing.orderLine')
    .select(['orderId', 'ingredientId', 'packName', 'packs'])
    .where(
      'orderId',
      'in',
      recent.map((r) => r.id),
    )
    .execute()
  const linesOf = Map.groupBy(lines, (l) => l.orderId)
  const goods = goodsOf(input.lines)
  askIfSaved(
    input,
    recent.filter((r) => goodsOf(linesOf.get(r.id) ?? []) === goods),
  )
}

export async function createOrder(
  ctx: Ctx,
  input: z.output<typeof OrderInput>,
  { unattended = false } = {},
): Promise<PurchaseOrder & { again?: boolean }> {
  if (input.sendingKey) {
    await ctx.lock(`purchasing.sending:${input.sendingKey}`)
    const saved = await ctx.tx
      .selectFrom('purchasing.order')
      .select('id')
      .where('sendingKey', '=', input.sendingKey)
      .executeTakeFirst()
    const [first] = saved ? await listOrders(ctx, saved.id) : []
    if (first) return { ...first, again: true }
    await askAboutEqual(ctx, input)
  }
  const supplier = await getSupplier(ctx, input.supplierId)
  const ingredients = new Map(
    (
      await ingredientIndex(
        ctx,
        input.lines.map((l) => l.ingredientId),
      )
    ).map((i) => [i.id, i]),
  )
  const totalFils = input.lines.reduce((s, l) => s + priceOfPacks(l.priceFils, l.packs), 0)
  const { approvalAboveFils } = await buyingSettings(ctx)
  const { emirate } = await getBranch(ctx)
  const licence = supplierLicence(supplier.licenceExpiresOn, emirate, localDate(ctx.now))
  const mayApprove = !unattended && ctx.can('purchasing.approve_order')
  const unapproved = supplierApprovalBlocks(supplier.approval, emirate, localDate(ctx.now))
  if (unapproved && mayApprove && !input.licenceOverride) {
    throw invalid('supplier_not_approved', `${supplier.name} is not an approved supplier`, {
      name: supplier.name,
    })
  }
  const [banned] = bannedGoods([...ingredients.values()], emirate, localDate(ctx.now))
  // A banned single-use item is bought only when somebody who may approve orders says why.
  if (banned && mayApprove && !input.bannedOverride) {
    throw invalid('banned_single_use', `${banned.name} is banned here`, { name: banned.name })
  }
  // Where a lapsed licence blocks, only somebody who may approve orders buys anyway, and says why.
  if (licence.blocks && mayApprove && !input.licenceOverride) {
    throw invalid('supplier_licence_lapsed', `The licence of ${supplier.name} has run out`, {
      name: supplier.name,
    })
  }
  const waits =
    ((licence.blocks || unapproved || !!banned) && !mayApprove) ||
    (approvalAboveFils !== null && totalFils > approvalAboveFils && !mayApprove)
  const id = ctx.newId()
  const number = await ctx.nextNumber('purchasing.order')
  await ctx.tx
    .insertInto('purchasing.order')
    .values({
      id,
      companyId: ctx.companyId,
      createdAt: ctx.now.toISOString(),
      branchId: ctx.branch,
      number,
      supplierId: supplier.id,
      status: waits ? 'awaiting_approval' : 'approved',
      expectedOn: input.expectedOn ?? null,
      note: input.note ?? null,
      totalFils,
      bannedApprovedBy: banned && mayApprove ? ctx.actor.id : null,
      sendingKey: input.sendingKey ?? null,
      sentByName: input.sendingKey ? ctx.actor.name : null,
    })
    .execute()
  await ctx.tx
    .insertInto('purchasing.orderLine')
    .values(
      input.lines.map((line, position) => {
        const ingredient = ingredients.get(line.ingredientId)
        if (!ingredient) throw notFound('Ingredient')
        return {
          id: ctx.newId(),
          companyId: ctx.companyId,
          orderId: id,
          ingredientName: ingredient.name,
          ingredientNameAr: ingredient.nameAr,
          position,
          ...line,
        }
      }),
    )
    .execute()
  if (waits) {
    await ctx.notify({
      kind: 'purchasing.order_to_approve',
      params: { number, supplier: supplier.name },
      link: '/purchasing/orders',
      permission: 'purchasing.approve_order',
      dedupeKey: `purchasing.order:${id}`,
    })
  }
  await ctx.audit('purchasing.order_created', {
    entity: 'order',
    entityId: id,
    details: {
      number,
      totalFils,
      ...(licence.lapsed ? { licenceLapsed: true, reason: input.licenceOverride ?? null } : {}),
      ...(supplier.approval === 'approved'
        ? {}
        : { approval: supplier.approval, reason: input.licenceOverride ?? null }),
      ...(banned ? { bannedItem: banned.name, bannedReason: input.bannedOverride ?? null } : {}),
    },
  })
  await ctx.live('purchasing')
  const [order] = await listOrders(ctx, id)
  if (!order) throw notFound('Order')
  return order
}

export async function moveOrder(
  ctx: Ctx,
  id: string,
  action: 'approve' | 'sent' | 'cancel' | 'close',
): Promise<PurchaseOrder> {
  const row = await ctx.tx
    .selectFrom('purchasing.order')
    .select('status')
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Order')
  const allowed = {
    approve: ['awaiting_approval'],
    sent: ['approved', 'sent'],
    cancel: ['awaiting_approval', 'approved', 'sent'],
    close: ['partly_received'],
  }[action]
  if (!allowed.includes(row.status)) throw conflict('order_state', 'The order has already moved on')
  if (action === 'approve') ctx.require('purchasing.approve_order')
  await ctx.tx
    .updateTable('purchasing.order')
    .set(
      action === 'approve'
        ? // Approving an order that was held allows whatever it holds, banned items included.
          { status: 'approved', approvedBy: ctx.actor.id, bannedApprovedBy: ctx.actor.id }
        : { status: action === 'sent' ? 'sent' : action === 'close' ? 'received' : 'cancelled' },
    )
    .where('id', '=', id)
    .execute()
  await ctx.audit(`purchasing.order_${action}`, { entity: 'order', entityId: id })
  await ctx.live('purchasing')
  const [order] = await listOrders(ctx, id)
  if (!order) throw notFound('Order')
  return order
}

/** The words behind a suggestion: why this supplier, and what the next one would cost. `offers` is best first. */
function whyCheapest(
  offers: readonly {
    supplierId: string
    priceFils: number
    packQty: number
    chosen: 'preferred' | 'backup' | null
  }[],
  suppliers: ReadonlyMap<string, { name: string; nameAr: string | null }>,
) {
  const [best, next] = offers
  if (!best) return null
  const other = next ? suppliers.get(next.supplierId) : undefined
  const unit = (o: typeof best) => o.priceFils / o.packQty
  return {
    chosen: best.chosen,
    suppliers: offers.length,
    nextName: other?.name ?? null,
    nextNameAr: other?.nameAr ?? null,
    nextMorePercent: next && unit(best) > 0 ? Math.round((unit(next) / unit(best) - 1) * 100) : null,
  }
}

/**
 * Each supplier's newest price of each ingredient: the preferred supplier first, then the backup, then the cheapest for
 * the same quantity.
 */
export async function cheapestOffers(ctx: Ctx, ingredientIds: readonly string[]) {
  const newest = await ctx.tx
    .selectFrom('purchasing.price as p')
    .innerJoin('purchasing.supplier as s', 's.id', 'p.supplierId')
    .distinctOn(['p.ingredientId', 'p.supplierId'])
    .select(['p.ingredientId', 'p.supplierId', 'p.packName', 'p.packQty', 'p.priceFils'])
    .where('s.status', '=', 'active')
    .where('p.ingredientId', 'in', [...ingredientIds])
    .orderBy('p.ingredientId')
    .orderBy('p.supplierId')
    .orderBy('p.recordedAt', 'desc')
    .execute()
  const chosen = await preferences(ctx, ingredientIds)
  const ranked = newest.map((p) => {
    const choice = chosen.get(p.ingredientId)
    const as =
      p.supplierId === choice?.preferredId
        ? ('preferred' as const)
        : p.supplierId === choice?.backupId
          ? ('backup' as const)
          : null
    return { ...p, chosen: as }
  })
  const rank = { preferred: 0, backup: 1, none: 2 }
  const perUnit = (p: (typeof ranked)[number]) => p.priceFils / p.packQty
  return Map.groupBy(
    ranked.toSorted((a, b) => rank[a.chosen ?? 'none'] - rank[b.chosen ?? 'none'] || perUnit(a) - perUnit(b)),
    (p) => p.ingredientId,
  )
}

/** What is on approved or waiting orders and has not arrived, by ingredient. */
export async function onOrderByIngredient(ctx: Ctx): Promise<Map<string, number>> {
  const open = (await listOrders(ctx)).filter((o) =>
    ['awaiting_approval', 'approved', 'sent', 'partly_received'].includes(o.status),
  )
  const out = new Map<string, number>()
  for (const line of open.flatMap((o) => o.lines)) {
    const left = Math.max(0, qtyOf(line.packQty, line.packs) - line.receivedQty)
    out.set(line.ingredientId, (out.get(line.ingredientId) ?? 0) + left)
  }
  return out
}

/** What is under its level, after what is already on the way, grouped by who last sold it to us. */
export async function suggestions(ctx: Ctx): Promise<OrderSuggestion[]> {
  const stock = (await stockList(ctx)).filter(
    (s) => s.status === 'active' && s.kind === 'bought' && s.reorderQty !== null,
  )
  const onOrder = await onOrderByIngredient(ctx)
  // What a recall blocked is on the shelf but cannot be cooked, so it has to be bought again.
  const have = (s: (typeof stock)[number]) => s.onHandQty - s.blockedQty
  const short = stock.filter((s) => have(s) + (onOrder.get(s.id) ?? 0) < (s.reorderQty ?? 0))
  if (short.length === 0) return []
  const offers = await cheapestOffers(
    ctx,
    short.map((s) => s.id),
  )
  const priceOf = new Map([...offers].map(([ingredientId, [best]]) => [ingredientId, best]))
  const use = await recentUse(ctx)
  const suppliers = new Map((await listSuppliers(ctx)).map((s) => [s.id, s]))
  const groups = Map.groupBy(short, (s) => priceOf.get(s.id)?.supplierId ?? '')
  return [...groups].map(([supplierId, items]) => {
    const lines = items.map((item) => {
      const price = priceOf.get(item.id)
      const used = use.get(item.id)
      const weekly = used ? Math.round((used.qty / used.days) * 7) : 0
      const onOrderQty = onOrder.get(item.id) ?? 0
      const level = item.reorderQty ?? 0
      // Back above the level, with a week of normal use on top (or the level again when use is unknown).
      const need = level - have(item) - onOrderQty + Math.max(weekly, level)
      const pack = price
        ? { name: price.packName, qty: price.packQty }
        : (item.packs[0] ?? {
            name: item.baseUnit === 'pc' ? 'pc' : item.baseUnit === 'g' ? 'kg' : 'L',
            qty: item.baseUnit === 'pc' ? 1_000 : 1_000_000,
          })
      return {
        ingredientId: item.id,
        name: item.name,
        nameAr: item.nameAr,
        baseUnit: item.baseUnit,
        onHandQty: have(item),
        reorderQty: level,
        onOrderQty,
        packName: pack.name,
        packQty: pack.qty,
        packs: packsFor(need, pack.qty),
        priceFils: price?.priceFils ?? 0,
        why: whyCheapest(offers.get(item.id) ?? [], suppliers),
      }
    })
    return {
      supplier: suppliers.get(supplierId) ?? null,
      lines,
      totalFils: lines.reduce((s, l) => s + priceOfPacks(l.priceFils, l.packs), 0),
    }
  })
}
