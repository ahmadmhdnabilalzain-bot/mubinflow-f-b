import {
  type CakeLine,
  type CakeOrder,
  type CakeOrderInput,
  Markdown,
  type ProductionRow,
  ScaleKind,
} from '@mubinflow/contracts'
import { sql } from 'kysely'
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { protectFile } from '../../../platform/files.ts'
import { archivePriceRule, itemIndex, savePriceRule } from '../../catalog/index.ts'
import { placeStaffOrder } from '../../ordering/index.ts'
import { takeDeposit } from '../../payments/index.ts'
import { lineAmount, productionList } from '../domain/bakery.ts'
import { scaleFor } from '../infrastructure/scale.ts'
import { counterPrices } from './beach.ts'
import { BAKERY, requireVenue, tradingDay } from './venue.ts'

const COLUMNS = [
  'id',
  'number',
  'status',
  'dueDay',
  'dueTime',
  'name',
  'phone',
  'lines',
  'designNote',
  'photoFileId',
  'depositFils',
  'checkId',
] as const

const select = (ctx: Ctx) =>
  ctx.tx.selectFrom('segments.cakeOrder').select(COLUMNS).where('branchId', '=', ctx.branch)

async function views(
  ctx: Ctx,
  rows: Awaited<ReturnType<ReturnType<typeof select>['execute']>>,
): Promise<CakeOrder[]> {
  const prices = rows.length ? await counterPrices(ctx) : new Map<string, number>()
  return rows.map((r) => {
    const lines = r.lines as unknown as CakeLine[]
    return {
      ...r,
      status: r.status as CakeOrder['status'],
      lines,
      estimateFils: lines.reduce(
        (s, l) => s + lineAmount(prices.get(l.menuItemId) ?? 0, l.qty, l.byWeight),
        0,
      ),
    }
  })
}

export async function listOrders(ctx: Ctx, which: 'open' | 'past') {
  await requireVenue(ctx, BAKERY)
  const rows = await select(ctx)
    .where('status', which === 'open' ? 'in' : 'not in', ['ordered', 'ready'])
    .orderBy('dueDay', which === 'open' ? 'asc' : 'desc')
    .orderBy('dueTime')
    .limit(200)
    .execute()
  return views(ctx, rows)
}

async function one(ctx: Ctx, id: string): Promise<CakeOrder> {
  const [view] = await views(ctx, await select(ctx).where('id', '=', id).execute())
  if (!view) throw notFound('Order')
  return view
}

async function menuLines(
  ctx: Ctx,
  wanted: readonly { menuItemId: string; qty: number }[],
): Promise<CakeLine[]> {
  const index = new Map((await itemIndex(ctx)).map((i) => [i.id, i]))
  return wanted.map((w) => {
    const item = index.get(w.menuItemId)
    if (item?.status !== 'active') throw notFound('Menu item')
    return {
      menuItemId: item.id,
      name: item.name,
      nameAr: item.nameAr,
      qty: w.qty,
      byWeight: item.soldBy === 'weight',
    }
  })
}

export async function takeCakeOrder(ctx: Ctx, id: string, input: z.output<typeof CakeOrderInput>) {
  await requireVenue(ctx, BAKERY)
  await ctx.lock(`segments.cake:${id}`)
  const before = await ctx.tx
    .selectFrom('segments.cakeOrder')
    .select(['status', 'branchId', 'depositPaymentId'])
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (before && before.branchId !== ctx.branch) throw notFound('Order')
  if (before && before.status !== 'ordered')
    throw conflict('order_made', 'This order is already made or closed')
  if (!before && input.dueDay < (await tradingDay(ctx))) throw invalid('day_past', 'This day is over')
  const values = {
    dueDay: input.dueDay,
    dueTime: input.dueTime || null,
    name: input.name,
    phone: input.phone || null,
    lines: json(await menuLines(ctx, input.lines)),
    designNote: input.designNote || null,
    photoFileId: input.photoFileId ?? null,
  }
  // A photo of a person's cake can show their name or face: only this team may open it.
  if (input.photoFileId) await protectFile(ctx, input.photoFileId, 'segments.bakery')
  let number: number
  if (before) {
    const updated = await ctx.tx
      .updateTable('segments.cakeOrder')
      .set(values)
      .where('id', '=', id)
      .returning('number')
      .executeTakeFirstOrThrow()
    number = updated.number
  } else {
    number = await ctx.nextNumber('segments.cake')
    await ctx.tx
      .insertInto('segments.cakeOrder')
      .values({
        ...values,
        id,
        companyId: ctx.companyId,
        branchId: ctx.branch,
        number,
        createdAt: ctx.now.toISOString(),
      })
      .execute()
  }
  const deposit = input.deposit
  if (deposit && deposit.paymentId !== before?.depositPaymentId) {
    ctx.require('payments.take')
    if (before?.depositPaymentId)
      throw conflict('deposit_taken', 'A deposit was already taken for this order')
    await takeDeposit(ctx, {
      paymentId: deposit.paymentId,
      method: deposit.method,
      amountFils: deposit.amountFils,
      detail: `${number} · ${input.name}`,
      reservationId: id,
    })
    await ctx.tx
      .updateTable('segments.cakeOrder')
      .set({ depositFils: deposit.amountFils, depositPaymentId: deposit.paymentId })
      .where('id', '=', id)
      .execute()
  }
  await ctx.audit('segments.cake_saved', {
    entity: 'cake_order',
    entityId: id,
    details: { number, name: input.name, dueDay: input.dueDay },
  })
  await ctx.live('segments', { id })
  return one(ctx, id)
}

async function lockCake(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .selectFrom('segments.cakeOrder')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Order')
  return row
}

export async function setCakeStatus(ctx: Ctx, id: string, input: { status: 'ready' | 'cancelled' }) {
  await requireVenue(ctx, BAKERY)
  const row = await lockCake(ctx, id)
  if (row.status === input.status) return { ok: true as const }
  if (row.status === 'collected' || row.status === 'cancelled' || row.orderId) {
    throw conflict('order_made', 'This order is already made or closed')
  }
  await ctx.tx.updateTable('segments.cakeOrder').set({ status: input.status }).where('id', '=', id).execute()
  await ctx.audit(`segments.cake_${input.status}`, { entity: 'cake_order', entityId: id })
  await ctx.live('segments', { id })
  return { ok: true as const }
}

/** Opens the bill. The till then offers the deposit, and takes the rest. */
export async function collect(ctx: Ctx, id: string): Promise<{ checkId: string }> {
  await requireVenue(ctx, BAKERY)
  const row = await lockCake(ctx, id)
  if (row.checkId) return { checkId: row.checkId }
  if (row.status === 'cancelled' || row.status === 'collected') {
    throw conflict('order_made', 'This order is already made or closed')
  }
  const lines = row.lines as unknown as CakeLine[]
  const order = await placeStaffOrder(ctx, {
    channel: 'counter',
    customerName: row.name,
    phone: row.phone,
    lines: lines.map((l) => ({ menuItemId: l.menuItemId, qty: l.qty })),
  })
  const checkId = order.checks[0]?.id
  if (!checkId) throw new Error('The order has no check')
  await ctx.tx
    .updateTable('segments.cakeOrder')
    .set({ orderId: order.id, checkId })
    .where('id', '=', id)
    .execute()
  await ctx.live('segments', { id })
  return { checkId }
}

export async function production(ctx: Ctx, day: string): Promise<ProductionRow[]> {
  await requireVenue(ctx, BAKERY)
  const rows = await select(ctx)
    .where('dueDay', '=', day)
    .where('status', '=', 'ordered')
    .orderBy(sql`number`)
    .execute()
  return productionList(
    rows.map((r) => ({
      orderNumber: r.number,
      note: r.designNote,
      lines: r.lines as unknown as CakeLine[],
    })),
  )
}

export async function weighAndSell(ctx: Ctx, input: { lines: { menuItemId: string; qty: number }[] }) {
  await requireVenue(ctx, BAKERY)
  const order = await placeStaffOrder(ctx, { channel: 'counter', lines: input.lines })
  const checkId = order.checks[0]?.id
  if (!checkId) throw new Error('The order has no check')
  return { checkId }
}

const SCALE = 'segments.scale'
const StoredScale = z.object({ kind: ScaleKind })
const testAllowed = (ctx: Ctx) => ctx.services.config.env !== 'production'

export async function readScale(ctx: Ctx) {
  await requireVenue(ctx, BAKERY)
  const { kind } = await ctx.setting(SCALE, StoredScale, { kind: 'none' })
  const scale = scaleFor(kind, testAllowed(ctx))
  return { kind, grams: (await scale?.read(ctx.branch)) ?? null, testAvailable: testAllowed(ctx) }
}

export async function saveScale(ctx: Ctx, input: z.output<typeof StoredScale>) {
  await requireVenue(ctx, BAKERY)
  if (input.kind === 'test' && !testAllowed(ctx)) {
    throw invalid('test_system_off', 'The practice scale is not offered on a live system')
  }
  await ctx.saveSetting(SCALE, input)
  await ctx.live('segments')
  return { ok: true as const }
}

const MARKDOWN = 'segments.markdown'
const NO_MARKDOWN = { on: false, from: '20:00', percent: 30, itemIds: [] }

export async function readMarkdown(ctx: Ctx) {
  await requireVenue(ctx, BAKERY)
  return ctx.setting(MARKDOWN, Markdown, NO_MARKDOWN)
}

/** The lower price is an offer of the menu, so every till, phone and kiosk of the branch charges it by itself. */
export async function saveMarkdown(ctx: Ctx, input: z.output<typeof Markdown>) {
  const branch = await requireVenue(ctx, BAKERY)
  if (input.on && input.itemIds.length === 0)
    throw invalid('choose_items', 'Choose what gets the lower price')
  await ctx.saveSetting(MARKDOWN, input)
  const { rows } = await sql<{
    id: string
  }>`select platform.stable_id(${ctx.companyId}::text, ${ctx.branch}::text, ${MARKDOWN}) as id`.execute(
    ctx.tx,
  )
  const id = (rows[0] as { id: string }).id
  if (input.on) {
    await savePriceRule(ctx, id, {
      name: 'End of day price',
      nameAr: 'سعر آخر اليوم',
      itemIds: input.itemIds,
      sectionIds: [],
      itemTypes: [],
      branchIds: [ctx.branch],
      channels: [],
      areaIds: null,
      guestTags: [],
      schedule: {
        days: [],
        from: input.from,
        to: `${String(branch.closingHour).padStart(2, '0')}:00`,
      },
      kind: 'percent_off',
      value: input.percent * 100,
      priority: 50,
    })
  } else {
    await archivePriceRule(ctx, id).catch((error: { code?: string }) => {
      // Never switched on, so there is nothing to end.
      if (error.code !== 'not_found') throw error
    })
  }
  await ctx.audit('segments.markdown_saved', { details: input })
  return { ok: true as const }
}
