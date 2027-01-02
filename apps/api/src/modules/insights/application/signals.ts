import type { EventPayload } from '@mubinflow/contracts'
import { businessDay, localDate } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { getBranch, listUsers } from '../../identity/index.ts'
import { ingredientIndex } from '../../stock/index.ts'
import { dirhams, rose } from '../domain/alerts.ts'
import { alertRule, raise } from './alerts.ts'
import type { CostedLine } from './facts.ts'
import { stableId } from './ids.ts'

/**
 * The record of things worth watching, written where they happen, and the alerts they raise. Alerts are raised only
 * here, on the server where the thing happened, so nobody is told twice.
 */

type Event = { id: string; occurredAt: string }

export async function noteVoid(ctx: Ctx, event: EventPayload<'ordering.line_voided'>, meta: Event) {
  // The dishes of a set come after the set itself, which carries the money.
  if ((event.line.part ?? 0) > 0) return
  const inserted = await ctx.tx
    .insertInto('insights.void')
    .values({
      id: stableId(ctx.companyId, 'void', meta.id),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      businessDay: event.businessDay,
      at: meta.occurredAt,
      orderId: event.orderId,
      menuItemId: event.line.menuItemId,
      name: event.name ?? null,
      nameAr: event.nameAr ?? null,
      qty: event.line.qty,
      valueFils: event.valueFils,
      made: event.made,
      afterBill: event.afterBill ?? false,
      reason: event.reason,
      channel: event.channel,
      byName: event.byName ?? null,
    })
    .onConflict((c) => c.doNothing())
    .returning('id')
    .executeTakeFirst()
  if (!inserted) return

  if (event.afterBill) {
    await raise(ctx, await alertRule(ctx, 'void_after_bill'), {
      branchId: ctx.branch,
      once: event.orderId,
      params: { value: dirhams(event.valueFils), name: event.byName ?? '' },
    })
  }
  const rule = await alertRule(ctx, 'high_voids')
  const { value } = await ctx.tx
    .selectFrom('insights.void')
    .select((eb) => eb.fn.sum<string>('valueFils').as('value'))
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '=', event.businessDay)
    .executeTakeFirstOrThrow()
  if (Number(value) >= (rule.threshold ?? 0) && Number(value) > 0) {
    await raise(ctx, rule, {
      branchId: ctx.branch,
      once: `${ctx.branch}:${event.businessDay}`,
      params: { value: dirhams(Number(value)) },
    })
  }
}

export async function noteBillPrint(ctx: Ctx, event: EventPayload<'ordering.bill_printed'>, meta: Event) {
  const inserted = await ctx.tx
    .insertInto('insights.billPrint')
    .values({
      id: stableId(ctx.companyId, 'print', meta.id),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      businessDay: event.businessDay,
      at: meta.occurredAt,
      orderId: event.orderId,
      checkId: event.checkId,
      copy: event.copy,
      totalFils: event.totalFils,
      byName: event.byName,
    })
    .onConflict((c) => c.doNothing())
    .returning('id')
    .executeTakeFirst()
  const rule = await alertRule(ctx, 'reprints')
  if (inserted && event.copy >= (rule.threshold ?? 3)) {
    await raise(ctx, rule, {
      branchId: ctx.branch,
      once: event.checkId,
      params: { count: event.copy, name: event.byName, value: dirhams(event.totalFils) },
    })
  }
}

export async function noteDiscount(ctx: Ctx, event: EventPayload<'ordering.discount_given'>, meta: Event) {
  await ctx.tx
    .insertInto('insights.discount')
    .values({
      id: event.discountId,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      businessDay: event.businessDay,
      at: meta.occurredAt,
      orderId: event.orderId,
      kind: event.kind,
      value: event.value,
      reason: event.reason,
      byName: event.byName,
      approvedByName: event.approvedByName,
    })
    // The removal can be handled before the giving: that row then stays marked removed.
    .onConflict((c) =>
      c.column('id').doUpdateSet({
        orderId: event.orderId,
        kind: event.kind,
        value: event.value,
        reason: event.reason,
        byName: event.byName,
        approvedByName: event.approvedByName,
      }),
    )
    .execute()

  // Many discounts from one hand in one day is worth a look, whatever each of them was for.
  const rule = await alertRule(ctx, 'discount_cluster')
  const { count } = await ctx.tx
    .selectFrom('insights.discount')
    .select((eb) => eb.fn.countAll<string>().as('count'))
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '=', event.businessDay)
    .where('byName', '=', event.byName)
    .where('removed', '=', false)
    .executeTakeFirstOrThrow()
  if (Number(count) >= (rule.threshold ?? 5)) {
    await raise(ctx, rule, {
      branchId: ctx.branch,
      once: `${ctx.branch}:${event.businessDay}:${event.byName}`,
      params: { count: Number(count), name: event.byName },
    })
  }
}

export async function noteDiscountRemoved(
  ctx: Ctx,
  event: EventPayload<'ordering.discount_removed'>,
  meta: Event,
) {
  await ctx.tx
    .insertInto('insights.discount')
    .values({
      id: event.discountId,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      businessDay: event.businessDay,
      at: meta.occurredAt,
      orderId: event.orderId,
      kind: 'free',
      value: 0,
      reason: '',
      byName: '',
      removed: true,
    })
    .onConflict((c) => c.column('id').doUpdateSet({ removed: true }))
    .execute()
}

export async function noteDrawerOpened(ctx: Ctx, event: EventPayload<'payments.drawer_opened'>, meta: Event) {
  await ctx.tx
    .insertInto('insights.drawerOpen')
    .values({
      id: event.movementId,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      businessDay: event.businessDay,
      at: meta.occurredAt,
      reason: event.reason,
      byName: event.byName,
    })
    .onConflict((c) => c.doNothing())
    .execute()
}

export async function noteDrawerCount(ctx: Ctx, event: EventPayload<'payments.shift_closed'>, meta: Event) {
  const inserted = await ctx.tx
    .insertInto('insights.drawerCount')
    .values({
      id: event.shiftId,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      businessDay: event.businessDay,
      at: meta.occurredAt,
      staffId: event.staffId,
      expectedFils: event.expectedCashFils,
      countedFils: event.countedCashFils,
    })
    .onConflict((c) => c.doNothing())
    .returning('id')
    .executeTakeFirst()
  const short = event.expectedCashFils - event.countedCashFils
  const rule = await alertRule(ctx, 'cash_short')
  if (inserted && short > 0 && short >= (rule.threshold ?? 0)) {
    await raise(ctx, rule, { branchId: ctx.branch, once: event.shiftId, params: { value: dirhams(short) } })
  }
}

/** A comp is a decision, not a mistake, so only a line that brought money in is judged. */
export async function watchMargins(ctx: Ctx, lines: readonly CostedLine[]) {
  const below = lines.filter((l) => !l.incomplete && l.netFils > 0 && l.netFils < l.costFils)
  if (below.length === 0) return
  const rule = await alertRule(ctx, 'below_cost')
  for (const line of below) {
    await raise(ctx, rule, {
      branchId: line.branchId,
      once: `${line.branchId}:${line.menuItemId}:${line.businessDay}`,
      params: { name: line.name, price: dirhams(line.netFils), cost: dirhams(line.costFils) },
    })
  }
}

/** Compares each bought ingredient with what it cost on the bill before. */
export async function watchPrices(ctx: Ctx, bill: EventPayload<'purchasing.bill_posted'>) {
  const rule = await alertRule(ctx, 'price_rise')
  for (const line of bill.lines) {
    if (!line.ingredientId || !line.qty || line.netFils <= 0) continue
    const unitPriceMicro = Math.round((line.netFils * 1_000_000) / line.qty)
    await ctx.lock(`insights.price:${line.ingredientId}`)
    const before = await ctx.tx
      .selectFrom('insights.ingredientPrice')
      .select('unitPriceMicro')
      .where('ingredientId', '=', line.ingredientId)
      .where('billId', '<>', bill.billId)
      .where('date', '<=', bill.date)
      .orderBy('date', 'desc')
      .orderBy('createdAt', 'desc')
      .limit(1)
      .executeTakeFirst()
    await ctx.tx
      .insertInto('insights.ingredientPrice')
      .values({
        id: stableId(ctx.companyId, 'price', line.ingredientId, bill.billId),
        companyId: ctx.companyId,
        ingredientId: line.ingredientId,
        billId: bill.billId,
        date: bill.date,
        unitPriceMicro,
      })
      .onConflict((c) => c.doNothing())
      .execute()
    const old = before ? Number(before.unitPriceMicro) : 0
    if (!rose(old, unitPriceMicro, rule.threshold ?? 0)) continue
    const [ingredient] = await ingredientIndex(ctx, [line.ingredientId])
    await raise(ctx, rule, {
      branchId: null,
      once: `${line.ingredientId}:${bill.billId}`,
      params: {
        name: ingredient?.name ?? line.description,
        supplier: bill.supplierName,
        percent: Math.round(((unitPriceMicro - old) * 100) / old),
      },
    })
  }
}

export async function noteLowStock(ctx: Ctx, event: EventPayload<'stock.low'>) {
  await raise(ctx, await alertRule(ctx, 'low_stock'), {
    branchId: ctx.branch,
    once: `${ctx.branch}:${event.ingredientId}:${localDate(ctx.now)}`,
    params: { name: event.name },
  })
}

/** The trading day it is now in this branch. */
export async function tradingDay(ctx: Ctx, branchId: string): Promise<string> {
  return businessDay(ctx.now, (await getBranch(ctx, branchId)).closingHour)
}

/** The same guest on many bills of one person in a day: loyalty can be earned for a friend this way. */
export async function watchGuestCluster(ctx: Ctx, invoice: EventPayload<'tax.invoice_issued'>) {
  const { guestId, staffId, businessDay } = invoice
  if (!guestId || !staffId || invoice.replacesInvoiceId) return
  const rule = await alertRule(ctx, 'guest_cluster')
  const { count } = await ctx.tx
    .selectFrom('insights.sale')
    .select((eb) => eb.fn.countAll<string>().as('count'))
    .where('branchId', '=', invoice.branchId)
    .where('businessDay', '=', businessDay)
    .where('doc', '=', 'invoice')
    .where('replacesInvoiceId', 'is', null)
    .where('staffId', '=', staffId)
    .where('guestId', '=', guestId)
    .executeTakeFirstOrThrow()
  if (Number(count) < (rule.threshold ?? 4)) return
  const person = (await listUsers(ctx)).find((u) => u.id === staffId)
  await raise(ctx, rule, {
    branchId: invoice.branchId,
    once: `${invoice.branchId}:${businessDay}:${staffId}:${guestId}`,
    params: { count: Number(count), name: person?.name ?? '' },
  })
}
