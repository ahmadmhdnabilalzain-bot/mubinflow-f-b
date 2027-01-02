/**
 * What a manager is asked about, read from the order itself: the dish, what it costs now and what it will cost.
 */
import { orderingApi, returnsApi } from '@mubinflow/contracts'
import { applyRate, roundDiv } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { describeApproval, type Subject } from '../../identity/index.ts'
import { movedLines } from './saved-prices.ts'
import { loadState, type OrderRow, visibleChecksOf } from './state.ts'

const orderRow = (ctx: Ctx, id: string) =>
  ctx.tx.selectFrom('ordering.guestOrder').selectAll().where('id', '=', id).executeTakeFirst()

const lineRow = (ctx: Ctx, id: string) =>
  ctx.tx.selectFrom('ordering.orderLine').selectAll().where('id', '=', id).executeTakeFirst()

/** An order's number, what its bills come to and what is still open on them. Null when it is gone. */
export async function orderStake(
  ctx: Ctx,
  orderId: string,
): Promise<{ name: string; totalFils: number; openFils: number } | null> {
  const order = await orderRow(ctx, orderId)
  if (!order) return null
  const checks = visibleChecksOf(await loadState(ctx, order as OrderRow))
  return {
    name: `#${order.number}`,
    totalFils: checks.reduce((sum, c) => sum + c.totals.totalFils, 0),
    openFils: checks.reduce((sum, c) => sum + c.openFils, 0),
  }
}

/** The same for the order of one bill, with what that bill has open. */
export async function checkStake(ctx: Ctx, checkId: string) {
  const check = await ctx.tx
    .selectFrom('ordering.guestCheck')
    .select(['orderId', 'invoiceId'])
    .where('id', '=', checkId)
    .executeTakeFirst()
  if (!check) return null
  const order = await orderRow(ctx, check.orderId)
  if (!order) return null
  const found = (await loadState(ctx, order as OrderRow)).checks.find((c) => c.row.id === checkId)
  return {
    name: `#${order.number}`,
    totalFils: found?.totals.totalFils ?? 0,
    openFils: found?.openFils ?? 0,
    invoiceId: check.invoiceId,
  }
}

const dish = (line: { name: string; nameAr: string | null; qty: number; soldBy: string }) => {
  const count = line.soldBy === 'portion' && line.qty > 1_000 ? `${line.qty / 1_000}× ` : ''
  return { name: `${count}${line.name}`, nameAr: line.nameAr && `${count}${line.nameAr}` }
}

/** What a discount takes off this much. */
const taken = (kind: string, value: number, base: number) =>
  kind === 'free' ? base : kind === 'percent' ? applyRate(base, value) : Math.min(value, base)

async function discountBase(ctx: Ctx, orderId: string, lineId: string | null | undefined) {
  if (lineId) {
    const line = await lineRow(ctx, lineId)
    return line ? { ...dish(line), baseFils: line.grossFils } : null
  }
  const order = await orderRow(ctx, orderId)
  if (!order) return null
  const { sum } = await ctx.tx
    .selectFrom('ordering.orderLine')
    .select((eb) => eb.fn.sum<number>('grossFils').as('sum'))
    .where('orderId', '=', orderId)
    .where('state', 'in', ['draft', 'pending', 'sent'])
    .executeTakeFirstOrThrow()
  const name = `#${order.number}`
  return { name, nameAr: name, baseFils: Number(sum ?? 0) }
}

/** Saved lines sent at the price they had: what they cost today and what will be charged instead. */
async function keptPrices(ctx: Ctx, orderId: string, keep: boolean | undefined): Promise<Subject | null> {
  const order = await orderRow(ctx, orderId)
  if (!order) return null
  const drafts = await ctx.tx
    .selectFrom('ordering.orderLine')
    .selectAll()
    .where('orderId', '=', orderId)
    .where('state', '=', 'draft')
    .execute()
  const moved = keep ? await movedLines(ctx, order as OrderRow, drafts) : []
  if (moved.length === 0) {
    const stake = await orderStake(ctx, orderId)
    return stake && { name: stake.name, amountFils: stake.totalFils }
  }
  const of = (priceOf: (m: (typeof moved)[number]) => number) =>
    moved.reduce((sum, m) => sum + Number(roundDiv(BigInt(priceOf(m)) * BigInt(m.line.qty), 1_000n)), 0)
  return {
    name: moved.map((m) => dish(m.line).name).join(', '),
    fromFils: of((m) => m.nowFils),
    toFils: of((m) => m.line.unitPriceFils),
  }
}

export function describeOrderingApprovals(): void {
  // Practising moves no money: the question itself says what is asked.
  describeApproval(orderingApi.startPractice, async () => ({}))
  describeApproval(orderingApi.addLines, (ctx, { params, body }) =>
    keptPrices(ctx, params.id, body.keepPrices),
  )
  describeApproval(orderingApi.send, (ctx, { params, body }) => keptPrices(ctx, params.id, body.keepPrices))
  describeApproval(returnsApi.record, async (ctx, { params, body }) => {
    const line = await lineRow(ctx, params.id)
    if (!line) return null
    const asked = body.qty && body.qty < line.qty ? body.qty : line.qty
    return {
      name: line.name,
      nameAr: line.nameAr,
      amountFils: Number(roundDiv(BigInt(line.grossFils) * BigInt(asked), BigInt(line.qty))),
    }
  })
  describeApproval(orderingApi.cancelLine, async (ctx, { params, body }) => {
    const line = await lineRow(ctx, params.id)
    if (!line) return null
    // Part of a line is worth that part of it.
    const asked = body.qty && body.qty < line.qty ? body.qty : line.qty
    return {
      name: line.name,
      nameAr: line.nameAr,
      amountFils: Number(roundDiv(BigInt(line.grossFils) * BigInt(asked), BigInt(line.qty))),
    }
  })
  describeApproval(orderingApi.setPrice, async (ctx, { params, body }) => {
    const line = await lineRow(ctx, params.id)
    return line ? { ...dish(line), fromFils: line.unitPriceFils, toFils: body.unitPriceFils } : null
  })
  describeApproval(orderingApi.addDiscount, async (ctx, { params, body }) => {
    const on = await discountBase(ctx, params.id, body.lineId)
    if (!on) return null
    const off = taken(body.kind, body.value ?? 0, on.baseFils)
    return { name: on.name, nameAr: on.nameAr, fromFils: on.baseFils, toFils: on.baseFils - off }
  })
  describeApproval(orderingApi.removeDiscount, async (ctx, { params }) => {
    const discount = await ctx.tx
      .selectFrom('ordering.discount')
      .select(['orderId', 'lineId', 'kind', 'value'])
      .where('id', '=', params.id)
      .executeTakeFirst()
    const on = discount && (await discountBase(ctx, discount.orderId, discount.lineId))
    if (!discount || !on) return null
    const off = taken(discount.kind, discount.value, on.baseFils)
    return { name: on.name, nameAr: on.nameAr, fromFils: on.baseFils - off, toFils: on.baseFils }
  })
  describeApproval(orderingApi.cancelOrder, async (ctx, { params }) => {
    const stake = await orderStake(ctx, params.id)
    return stake && { name: stake.name, amountFils: stake.totalFils }
  })
}
