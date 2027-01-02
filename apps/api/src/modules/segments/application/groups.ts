import type {
  FeeRow,
  FranchiseTerms,
  InternalLine,
  InternalOrder,
  KitchenSetup,
  SupplyItemInput,
} from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { sql } from 'kysely'
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { listBranches } from '../../identity/index.ts'
import { monthFees, transferValue } from '../domain/groups.ts'
import { tradingDay } from './venue.ts'

const KITCHEN = 'segments.kitchen'
const StoredKitchen = z.object({ kitchenBranchId: z.uuid().nullable() })

const kitchenId = async (ctx: Ctx) =>
  (await ctx.setting(KITCHEN, StoredKitchen, { kitchenBranchId: null })).kitchenBranchId

export async function kitchenSetup(ctx: Ctx): Promise<KitchenSetup> {
  const items = await ctx.tx
    .selectFrom('segments.supplyItem')
    .select(['id', 'name', 'nameAr', 'unit', 'transferPriceFils', 'active'])
    .orderBy('name')
    .execute()
  return { kitchenBranchId: await kitchenId(ctx), items }
}

async function assertBranch(ctx: Ctx, id: string) {
  if (!(await listBranches(ctx)).some((b) => b.id === id)) throw notFound('Branch')
}

export async function setKitchen(ctx: Ctx, input: { kitchenBranchId: string | null }) {
  if (input.kitchenBranchId) await assertBranch(ctx, input.kitchenBranchId)
  await ctx.saveSetting(KITCHEN, input, null)
  await ctx.audit('segments.kitchen_set', { details: input })
  await ctx.live('segments', { branchId: null })
  return { ok: true as const }
}

export async function saveSupplyItem(ctx: Ctx, id: string, input: z.output<typeof SupplyItemInput>) {
  const values = { ...input, nameAr: input.nameAr || null }
  await ctx.tx
    .insertInto('segments.supplyItem')
    .values({ id, companyId: ctx.companyId, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  await ctx.audit('segments.supply_item_saved', {
    entity: 'supply_item',
    entityId: id,
    details: { name: input.name, transferPriceFils: input.transferPriceFils },
  })
  await ctx.live('segments', { branchId: null })
  return { ok: true as const }
}

const select = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('segments.internalOrder')
    .selectAll()
    .where((eb) => eb.or([eb('fromBranchId', '=', ctx.branch), eb('kitchenBranchId', '=', ctx.branch)]))

type Row = Awaited<ReturnType<ReturnType<typeof select>['executeTakeFirstOrThrow']>>

const view = (r: Row): InternalOrder => {
  const lines = r.lines as unknown as InternalLine[]
  return {
    id: r.id,
    number: r.number,
    status: r.status as InternalOrder['status'],
    fromBranchId: r.fromBranchId,
    kitchenBranchId: r.kitchenBranchId,
    needDay: r.needDay,
    note: r.note,
    lines,
    totalFils: transferValue(lines),
    requestedAt: r.requestedAt,
    requestedBy: r.requestedBy,
  }
}

export async function listOrders(ctx: Ctx, which: 'open' | 'past') {
  const rows = await select(ctx)
    .where('status', which === 'open' ? 'in' : 'not in', ['requested', 'sent'])
    .orderBy('needDay', which === 'open' ? 'asc' : 'desc')
    .orderBy('number')
    .limit(200)
    .execute()
  return rows.map(view)
}

async function lockInternal(ctx: Ctx, id: string): Promise<Row> {
  const row = await select(ctx).where('id', '=', id).forUpdate().executeTakeFirst()
  if (!row) throw notFound('Order')
  return row
}

const announce = async (ctx: Ctx, row: { id: string; fromBranchId: string; kitchenBranchId: string }) => {
  await ctx.live('segments', { id: row.id, branchId: row.fromBranchId })
  await ctx.live('segments', { id: row.id, branchId: row.kitchenBranchId })
}

export async function requestOrder(
  ctx: Ctx,
  id: string,
  input: { needDay: string; note?: string | null | undefined; lines: { itemId: string; qty: number }[] },
) {
  await ctx.lock(`segments.internal:${id}`)
  const before = await select(ctx).where('id', '=', id).forUpdate().executeTakeFirst()
  if (before) {
    if (before.status !== 'requested' || before.fromBranchId !== ctx.branch) {
      throw conflict('already_sent', 'This order is already on its way or closed')
    }
  } else if (input.needDay < (await tradingDay(ctx))) throw invalid('day_past', 'This day is over')
  const kitchen = await kitchenId(ctx)
  if (!kitchen) throw invalid('no_kitchen', 'Choose the central kitchen first')
  if (kitchen === ctx.branch) throw invalid('own_kitchen', 'This branch is the central kitchen')
  const wanted = input.lines.filter((l) => l.qty > 0)
  const items = await ctx.tx
    .selectFrom('segments.supplyItem')
    .selectAll()
    .where('active', '=', true)
    .execute()
  const lines: InternalLine[] = wanted.map((w) => {
    const item = items.find((i) => i.id === w.itemId)
    if (!item) throw notFound('Item')
    // The price is the one of the day it was asked.
    return {
      itemId: item.id,
      name: item.name,
      nameAr: item.nameAr,
      unit: item.unit,
      qty: w.qty,
      sentQty: null,
      priceFils: item.transferPriceFils,
    }
  })
  if (lines.length === 0) throw invalid('nothing_ordered', 'Nothing was chosen')
  const values = { needDay: input.needDay, note: input.note || null, lines: json(lines) }
  if (before) {
    await ctx.tx.updateTable('segments.internalOrder').set(values).where('id', '=', id).execute()
  } else {
    await ctx.tx
      .insertInto('segments.internalOrder')
      .values({
        ...values,
        id,
        companyId: ctx.companyId,
        fromBranchId: ctx.branch,
        kitchenBranchId: kitchen,
        number: await ctx.nextNumber('segments.internal'),
        requestedAt: ctx.now.toISOString(),
        requestedBy: ctx.actor.name,
      })
      .execute()
    await ctx.notify({
      kind: 'segments.internal_order',
      permission: 'segments.internal_orders',
      branchId: kitchen,
      link: '/kitchen-orders',
      dedupeKey: `segments.internal:${id}`,
    })
  }
  await ctx.audit('segments.internal_ordered', { entity: 'internal_order', entityId: id })
  const row = await lockInternal(ctx, id)
  await announce(ctx, row)
  return view(row)
}

export async function sendOrder(
  ctx: Ctx,
  id: string,
  input: { lines?: { itemId: string; qty: number }[] | undefined },
) {
  const row = await lockInternal(ctx, id)
  if (row.kitchenBranchId !== ctx.branch) throw invalid('kitchen_only', 'Only the central kitchen sends it')
  if (row.status === 'sent') return view(row)
  if (row.status !== 'requested') throw conflict('already_sent', 'This order is already on its way or closed')
  const lines = (row.lines as unknown as InternalLine[]).map((l) => ({
    ...l,
    sentQty: input.lines?.find((x) => x.itemId === l.itemId)?.qty ?? l.qty,
  }))
  await ctx.tx
    .updateTable('segments.internalOrder')
    .set({ status: 'sent', lines: json(lines) })
    .where('id', '=', id)
    .execute()
  await ctx.audit('segments.internal_sent', { entity: 'internal_order', entityId: id })
  await announce(ctx, row)
  return view(await lockInternal(ctx, id))
}

export async function setInternalStatus(ctx: Ctx, id: string, input: { status: 'received' | 'cancelled' }) {
  const row = await lockInternal(ctx, id)
  if (row.status === input.status) return view(row)
  if (row.fromBranchId !== ctx.branch) throw invalid('asker_only', 'Only the branch that ordered can do this')
  const from = input.status === 'received' ? 'sent' : 'requested'
  if (row.status !== from) {
    throw conflict('already_sent', 'This order is already on its way or closed')
  }
  await ctx.tx
    .updateTable('segments.internalOrder')
    .set({ status: input.status, receivedAt: input.status === 'received' ? ctx.now.toISOString() : null })
    .where('id', '=', id)
    .execute()
  await ctx.audit(`segments.internal_${input.status}`, { entity: 'internal_order', entityId: id })
  await announce(ctx, row)
  return view(await lockInternal(ctx, id))
}

export async function productionPlan(ctx: Ctx, day: string) {
  const rows = await select(ctx)
    .where('kitchenBranchId', '=', ctx.branch)
    .where('needDay', '=', day)
    .where('status', '=', 'requested')
    .execute()
  const plan = new Map<
    string,
    {
      itemId: string
      name: string
      nameAr: string | null
      unit: string
      qty: number
      branches: { branchId: string; qty: number }[]
    }
  >()
  for (const order of rows.map(view)) {
    for (const l of order.lines) {
      const row = plan.get(l.itemId) ?? { ...l, qty: 0, branches: [] }
      row.qty += l.qty
      const own = row.branches.find((b) => b.branchId === order.fromBranchId)
      if (own) own.qty += l.qty
      else row.branches.push({ branchId: order.fromBranchId, qty: l.qty })
      plan.set(l.itemId, {
        itemId: l.itemId,
        name: l.name,
        nameAr: l.nameAr,
        unit: l.unit,
        qty: row.qty,
        branches: row.branches,
      })
    }
  }
  return [...plan.values()].sort((a, b) => a.name.localeCompare(b.name))
}

const terms = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('segments.franchise')
    .select([
      'franchiseBranchId as branchId',
      'royaltyBp',
      'marketingBp',
      'minimumFils',
      'lockMenu',
      'active',
    ])
    .execute()

export const listFranchise = (ctx: Ctx): Promise<FranchiseTerms[]> => terms(ctx)

export async function saveFranchise(ctx: Ctx, input: FranchiseTerms) {
  await assertBranch(ctx, input.branchId)
  const { branchId, ...values } = input
  await ctx.tx
    .insertInto('segments.franchise')
    .values({
      id: sql<string>`platform.stable_id(${ctx.companyId}::text, ${branchId}::text, 'franchise')`,
      companyId: ctx.companyId,
      franchiseBranchId: branchId,
      ...values,
    })
    .onConflict((c) => c.columns(['companyId', 'franchiseBranchId']).doUpdateSet(values))
    .execute()
  await ctx.audit('segments.franchise_saved', { details: input })
  await ctx.live('segments', { branchId: null })
  return { ok: true as const }
}

/** Keeps the net sales of franchise branches, from the moment they are one. */
export async function recordSale(
  ctx: Ctx,
  document: { id: string; branchId: string; businessDay: string; netFils: number },
) {
  const franchise = await ctx.tx
    .selectFrom('segments.franchise')
    .select('id')
    .where('franchiseBranchId', '=', document.branchId)
    .where('active', '=', true)
    .executeTakeFirst()
  if (!franchise) return
  await ctx.tx
    .insertInto('segments.franchiseSale')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: document.branchId,
      sourceId: document.id,
      day: document.businessDay,
      netFils: document.netFils,
    })
    .onConflict((c) => c.columns(['companyId', 'sourceId']).doNothing())
    .execute()
}

export async function monthStatement(ctx: Ctx, month: string): Promise<FeeRow[]> {
  const first = `${month}-01`
  const next = `${addDays(first, 32).slice(0, 7)}-01`
  const sales = await ctx.tx
    .selectFrom('segments.franchiseSale')
    .select(['branchId', sql<number>`sum(net_fils)::bigint`.as('net')])
    .where('day', '>=', first)
    .where('day', '<', next)
    .groupBy('branchId')
    .execute()
  return (await terms(ctx))
    .filter((t) => t.active)
    .map((t) => {
      const netSalesFils = Number(sales.find((s) => s.branchId === t.branchId)?.net ?? 0)
      return { branchId: t.branchId, netSalesFils, ...monthFees(netSalesFils, t) }
    })
}

/**
 * A franchisee's own people run their branch but do not change the brand's menu or its prices. Head office, with
 * rights in every branch, is never held back.
 */
export async function assertMenuOpen(ctx: Ctx): Promise<void> {
  const { actor } = ctx
  if (actor.kind !== 'user') return
  if ([...actor.everywhere].some((p) => p.startsWith('catalog.'))) return
  const branches = [...actor.byBranch.keys()]
  if (branches.length === 0) return
  const locked = await ctx.tx
    .selectFrom('segments.franchise')
    .select('franchiseBranchId')
    .where('lockMenu', '=', true)
    .where('active', '=', true)
    .execute()
  const ids = new Set(locked.map((l) => l.franchiseBranchId))
  if (branches.every((b) => ids.has(b))) {
    throw invalid('menu_locked', 'The menu of this franchise is set by head office')
  }
}
