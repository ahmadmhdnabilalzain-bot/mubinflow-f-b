/**
 * The mistakes and returns book: a sent dish came back. What is done about it uses the ordinary ways of the product (a
 * kitchen ticket, a cancellation with its approval), so nothing is charged or counted in a second way.
 */
import type {
  BodyOf,
  DishReturn,
  MyReturn,
  ReturnProblem,
  ReturnSource,
  ReturnsBook,
  returnsApi,
} from '@mubinflow/contracts'
import { addDays, localDate, localTime, roundDiv } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, forbidden, invalid, notFound } from '../../../platform/errors.ts'
import { hasFile, protectFile } from '../../../platform/files.ts'
import { costsOfLines } from '../../stock/index.ts'
import { lineDiscount } from '../domain/money.ts'
import { dayPart, figures, grouped } from '../domain/returns.ts'
import { remake, soldItems } from './kitchen.ts'
import { cancelLine, linesById } from './lines.ts'
import { announce, assertSameMode } from './practice.ts'
import { about, tableIdsOf, touched } from './shared.ts'
import { assertInCharge, discountRules, type LineRow, loadState, lockOrder, type OrderRow } from './state.ts'

/** Two people telling of one plate do so at nearly the same moment. */
const SAME_PLATE_MS = 2 * 60_000

function requireFloorOrKitchen(ctx: Ctx): void {
  if (!ctx.can('ordering.run_kitchen')) ctx.require('ordering.take_orders')
}

/** What the guest had been asked to pay for that many of the line. */
async function priceOfPart(ctx: Ctx, order: OrderRow, line: LineRow, qty: number): Promise<number> {
  const rules = discountRules((await loadState(ctx, order)).discounts)
  const value =
    line.grossFils -
    lineDiscount(
      line.grossFils,
      rules.find((r) => r.lineId === line.id),
    )
  return Number(roundDiv(BigInt(value) * BigInt(qty), BigInt(line.qty)))
}

export async function recordReturn(
  ctx: Ctx,
  lineId: string,
  input: BodyOf<typeof returnsApi.record>,
): Promise<{ id: string; orderId: string }> {
  requireFloorOrKitchen(ctx)
  await assertInCharge(ctx)
  const found = await ctx.tx
    .selectFrom('ordering.orderLine')
    .select('orderId')
    .where('id', '=', lineId)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!found) throw notFound('Item')
  const order = await lockOrder(ctx, found.orderId)
  await assertSameMode(ctx, order)
  const [line] = await linesById(ctx, [lineId])
  if (!line) throw notFound('Item')
  if (line.state !== 'sent') throw conflict('not_sent', 'Only a dish that was sent can come back')
  const qty = input.qty ?? line.qty
  if (qty > line.qty) throw invalid('too_many', 'There are not that many on this line')
  if (qty < line.qty && (line.soldBy !== 'portion' || qty % 1_000)) {
    throw invalid('whole_portions_only', 'Choose whole portions')
  }
  const twice = await ctx.tx
    .selectFrom('ordering.dishReturn')
    .select('id')
    .where('lineId', '=', lineId)
    .where('problem', '=', input.problem)
    .where('at', '>', new Date(ctx.now.getTime() - SAME_PLATE_MS).toISOString())
    .executeTakeFirst()
  if (twice) throw conflict('already_came_back', 'This was just recorded for this dish')

  const cooked = await ctx.tx
    .selectFrom('ordering.ticketLine as l')
    .innerJoin('ordering.ticket as t', 't.id', 'l.ticketId')
    .select(['t.stationId', 't.startedBy', 't.startedById'])
    .where('l.lineId', '=', lineId)
    .orderBy('t.sentAt')
    .orderBy('t.id')
    .executeTakeFirst()
  const takenOff = input.outcome === 'removed' || input.outcome === 'swapped'
  const lostFils = takenOff ? await priceOfPart(ctx, order, line, qty) : 0
  if (takenOff) {
    if (!input.reason) throw invalid('reason_needed', 'Say why it is taken off')
    // The bill's own rules: who may, what has been paid, and what the kitchen and stock are told.
    await cancelLine(ctx, lineId, { reason: input.reason, made: true, qty })
  } else if (input.outcome === 'remade') {
    await remake(ctx, order, line, qty)
  }

  const id = ctx.newId()
  if (input.photoFileId && (await hasFile(ctx, input.photoFileId))) {
    await protectFile(ctx, input.photoFileId, 'ordering.view_history')
  }
  await ctx.tx
    .insertInto('ordering.dishReturn')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      orderId: order.id,
      lineId,
      qty,
      name: line.name,
      nameAr: line.nameAr,
      problem: input.problem,
      source: input.source,
      outcome: input.outcome,
      noteSealed: input.note ? await ctx.seal(input.note) : null,
      photoFileId: input.photoFileId ?? null,
      stationId: cooked?.stationId ?? null,
      waiterId: order.waiterId,
      waiterName: order.waiterName,
      cookId: cooked?.startedById ?? null,
      cookName: cooked?.startedBy ?? null,
      lostFils,
      recordedBy: ctx.actor.kind === 'user' ? ctx.actor.id : null,
      recordedByName: ctx.actor.name,
      businessDay: localDate(ctx.now),
      at: ctx.now.toISOString(),
    })
    .execute()
  // The activity log is not encrypted, so the note stays out of it.
  await ctx.audit('ordering.dish_returned', {
    entity: 'order',
    entityId: order.id,
    details: { number: order.number, name: line.name, problem: input.problem, outcome: input.outcome },
  })
  await announce(ctx, order, 'ordering.dish_returned', {
    ...about(order, await tableIdsOf(ctx, order.id)),
    returnId: id,
    orderNumber: order.number,
    lines: soldItems({ ...line, qty }),
    name: line.name,
    nameAr: line.nameAr,
    problem: input.problem,
    source: input.source,
    outcome: input.outcome,
    stationId: cooked?.stationId ?? null,
    waiterId: order.waiterId,
    lostFils,
    byName: ctx.actor.name,
  })
  await touched(ctx, order.id)
  return { id, orderId: order.id }
}

const returnRows = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('ordering.dishReturn as r')
    .innerJoin('ordering.guestOrder as o', 'o.id', 'r.orderId')
    .leftJoin('ordering.station as s', 's.id', 'r.stationId')
    .selectAll('r')
    .select(['o.number as orderNumber', 's.name as stationName', 's.nameAr as stationNameAr'])
    .where('r.branchId', '=', ctx.branch)
    .where('o.practice', '=', false)

const notesOf = async (ctx: Ctx, ids: readonly string[]) =>
  ids.length
    ? ctx.tx
        .selectFrom('ordering.dishReturnNote')
        .selectAll()
        .where('returnId', 'in', ids)
        .orderBy('at')
        // Two written within the same moment of the clock keep the order they were written in.
        .orderBy('createdAt')
        .orderBy('id')
        .execute()
    : []

async function opener(ctx: Ctx, sealed: (string | null)[]): Promise<(value: string | null) => string | null> {
  const values = sealed.filter((s): s is string => s !== null)
  const plain = await ctx.unseal(values)
  const known = new Map(values.map((v, i) => [v, plain[i] ?? '']))
  return (value) => (value === null ? null : (known.get(value) ?? null))
}

/** The food that was lost: what a dish costs, for as many as were thrown away or made a second time. */
async function foodCosts(
  ctx: Ctx,
  rows: readonly { id: string; lineId: string; qty: number; outcome: string }[],
): Promise<(id: string) => number | null> {
  const costs = await costsOfLines(
    ctx,
    rows.map((r) => r.lineId),
  )
  const byId = new Map(
    rows.map((r) => {
      const sale = costs.get(r.lineId)
      if (r.outcome === 'nothing') return [r.id, 0]
      if (!sale || sale.qty === 0) return [r.id, null]
      return [r.id, Number(roundDiv(BigInt(sale.costFils) * BigInt(r.qty), BigInt(sale.qty)))]
    }),
  )
  return (id) => byId.get(id) ?? null
}

async function loadReturns(ctx: Ctx, days: { from: string; to: string }): Promise<DishReturn[]> {
  const rows = await returnRows(ctx)
    .where('r.businessDay', '>=', days.from)
    .where('r.businessDay', '<=', days.to)
    .orderBy('r.at', 'desc')
    .orderBy('r.id')
    .execute()
  const notes = await notesOf(
    ctx,
    rows.map((r) => r.id),
  )
  const read = await opener(ctx, [...rows.map((r) => r.noteSealed), ...notes.map((n) => n.textSealed)])
  const cost = await foodCosts(ctx, rows)
  return rows.map((r) => {
    const mine = notes.filter((n) => n.returnId === r.id)
    return {
      id: r.id,
      orderId: r.orderId,
      orderNumber: r.orderNumber,
      name: r.name,
      nameAr: r.nameAr,
      qty: r.qty,
      problem: r.problem as ReturnProblem,
      // What was learned later counts.
      source: (mine.findLast((n) => n.source)?.source ?? r.source) as ReturnSource,
      outcome: r.outcome as DishReturn['outcome'],
      note: read(r.noteSealed),
      photoFileId: r.photoFileId,
      stationName: r.stationName,
      stationNameAr: r.stationNameAr,
      waiterName: r.waiterName,
      cookName: r.cookName,
      recordedByName: r.recordedByName,
      at: r.at,
      dayPart: dayPart(localTime(new Date(r.at))),
      foodCostFils: cost(r.id),
      lostFils: Number(r.lostFils),
      notes: mine.map((n) => ({
        id: n.id,
        text: read(n.textSealed),
        source: n.source as ReturnSource | null,
        byName: n.byName,
        at: n.at,
      })),
    }
  })
}

const monthDays = (first: string) => ({
  from: first,
  to: addDays(`${addDays(first, 31).slice(0, 7)}-01`, -1),
})

export async function returnsBook(ctx: Ctx, month: string): Promise<ReturnsBook> {
  const first = `${month}-01`
  const now = await loadReturns(ctx, monthDays(first))
  const before = await loadReturns(ctx, monthDays(`${addDays(first, -1).slice(0, 7)}-01`))
  const by = (of: (r: DishReturn) => [string, string | null, string | null][]) =>
    grouped(now, before, (r) => of(r).map(([key, name, nameAr]) => ({ key, name, nameAr })))
  return {
    month,
    total: figures(now),
    before: figures(before),
    byDish: by((r) => [[r.name, r.name, r.nameAr]]),
    byProblem: by((r) => [[r.problem, null, null]]),
    bySource: by((r) => [[r.source, null, null]]),
    byStation: by((r) => (r.stationName ? [[r.stationName, r.stationName, r.stationNameAr]] : [])),
    byPerson: by((r) =>
      [...new Set([r.waiterName, r.cookName].filter((n): n is string => n !== null))].map((n) => [n, n, n]),
    ),
    byDayPart: by((r) => [[r.dayPart, null, null]]),
    returns: now,
  }
}

const isInvolved = (ctx: Ctx, row: { waiterId: string | null; cookId: string | null }) =>
  ctx.actor.kind === 'user' && (row.waiterId === ctx.actor.id || row.cookId === ctx.actor.id)

export async function myReturns(ctx: Ctx): Promise<{ returns: MyReturn[] }> {
  const me = ctx.actor.kind === 'user' ? ctx.actor.id : null
  if (!me) return { returns: [] }
  const rows = await returnRows(ctx)
    .where('r.businessDay', '>=', addDays(localDate(ctx.now), -30))
    .where((eb) => eb.or([eb('r.waiterId', '=', me), eb('r.cookId', '=', me)]))
    .orderBy('r.at', 'desc')
    .limit(50)
    .execute()
  const notes = (
    await notesOf(
      ctx,
      rows.map((r) => r.id),
    )
  ).filter((n) => n.byId === me)
  const read = await opener(
    ctx,
    notes.map((n) => n.textSealed),
  )
  return {
    returns: rows.map((r) => ({
      id: r.id,
      orderNumber: r.orderNumber,
      name: r.name,
      nameAr: r.nameAr,
      problem: r.problem as ReturnProblem,
      outcome: r.outcome as MyReturn['outcome'],
      at: r.at,
      mySides: notes.filter((n) => n.returnId === r.id).flatMap((n) => read(n.textSealed) ?? []),
    })),
  }
}

/** The person concerned tells their side. Where it happened is for those who may see past orders. */
export async function addReturnNote(
  ctx: Ctx,
  id: string,
  body: BodyOf<typeof returnsApi.add>,
): Promise<void> {
  const row = await ctx.tx
    .selectFrom('ordering.dishReturn')
    .select(['waiterId', 'cookId', 'orderId'])
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!row) throw notFound('Record')
  const oversees = ctx.can('ordering.view_history')
  if (!oversees && (body.source || !isInvolved(ctx, row))) throw forbidden('ordering.view_history')
  if (!body.text && !body.source) throw invalid('note_needed', 'Write something first')
  await ctx.tx
    .insertInto('ordering.dishReturnNote')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      returnId: id,
      textSealed: body.text ? await ctx.seal(body.text) : null,
      source: body.source ?? null,
      byId: ctx.actor.kind === 'user' ? ctx.actor.id : null,
      byName: ctx.actor.name,
      at: ctx.now.toISOString(),
    })
    .execute()
  await ctx.live('ordering', { id: row.orderId })
}
