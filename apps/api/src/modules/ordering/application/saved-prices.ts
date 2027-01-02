/**
 * A line saved and not sent is charged at the price of the moment it goes: an offer that has ended does not wait
 * with it. Nobody is charged the new price unasked, and whoever may change prices can keep the old one.
 */
import type { Channel, PriceAnswers } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { AppError, conflict } from '../../../platform/errors.ts'
import { lineAmount, resolveLines } from '../../catalog/index.ts'
import { asInput, requestOf } from './lines.ts'
import { areaOf, guestOf, markChanged, tableIdsOf, wantedLater } from './shared.ts'
import { type LineRow, loadState, type OrderRow, resetSplit } from './state.ts'

interface Moved {
  line: LineRow
  nowFils: number
}

/** The unsent lines whose dish costs something else now. A price chosen by a person is theirs to keep. */
export async function movedLines(ctx: Ctx, order: OrderRow, lines: readonly LineRow[]): Promise<Moved[]> {
  // Most sendings have nothing saved: nothing is read for them.
  const open = lines.filter((l) => !l.priceSet && l.soldBy !== 'open')
  if (open.length === 0) return []
  const state = await loadState(ctx, order)
  const paid = new Set(
    state.checks.filter((c) => c.paidFils > 0).flatMap((c) => c.shares.map((s) => s.lineId)),
  )
  const held = open.filter((l) => !paid.has(l.id))
  if (held.length === 0) return []
  const who = {
    channel: order.channel as Channel,
    at: wantedLater(ctx, order),
    areaId: await areaOf(ctx, await tableIdsOf(ctx, order.id)),
    guestTags: (await guestOf(ctx, order))?.tags,
  }
  const priced = async (some: readonly LineRow[]) => {
    const now = await resolveLines(ctx, { ...who, lines: some.map((line) => requestOf(asInput(line))) })
    return some.flatMap((line, i) => {
      const nowFils = now[i]?.unitPriceFils
      return nowFils === undefined || nowFils === line.unitPriceFils ? [] : [{ line, nowFils }]
    })
  }
  try {
    // All at once: pricing reads the menu, which need not be read again for every line.
    return await priced(held)
  } catch (error) {
    if (!(error instanceof AppError)) throw error
  }
  // One of them cannot be priced any more, such as one taken off the menu: it goes at the price it has.
  const moved: Moved[] = []
  for (const line of held) {
    try {
      moved.push(...(await priced([line])))
    } catch (error) {
      if (!(error instanceof AppError)) throw error
    }
  }
  return moved
}

/** Stops the sending until the waiter has answered for every price that moved. */
export async function settlePrices(
  ctx: Ctx,
  order: OrderRow,
  lines: readonly LineRow[],
  answers: PriceAnswers,
): Promise<void> {
  const moved = await movedLines(ctx, order, lines)
  if (moved.length === 0) return
  const details = moved.map(({ line, nowFils }) => ({
    lineId: line.id,
    name: line.name,
    nameAr: line.nameAr,
    wasFils: line.unitPriceFils,
    nowFils,
  }))
  if (answers.keepPrices) {
    await ctx.allow('ordering.change_price')
    await ctx.tx
      .updateTable('ordering.orderLine')
      .set({ priceSet: true })
      .where(
        'id',
        'in',
        moved.map((m) => m.line.id),
      )
      .execute()
    await ctx.audit('ordering.price_kept', {
      entity: 'order',
      entityId: order.id,
      details: { number: order.number, lines: details },
    })
    return
  }
  const said = (m: Moved) => answers.prices?.some((p) => p.lineId === m.line.id && p.nowFils === m.nowFils)
  if (!moved.every(said)) {
    throw conflict('price_moved', 'A price has changed since this was saved', { lines: details })
  }
  await resetSplit(ctx, await loadState(ctx, order))
  for (const { line, nowFils } of moved) {
    const more = lineAmount(line as { soldBy: 'portion' }, nowFils - line.unitPriceFils, 0, line.qty)
    await ctx.tx
      .updateTable('ordering.orderLine')
      .set({ unitPriceFils: nowFils, grossFils: Math.max(0, line.grossFils + more) })
      .where('id', '=', line.id)
      .execute()
  }
  const changed = await markChanged(ctx, order)
  await ctx.audit('ordering.price_changed', {
    entity: 'order',
    entityId: order.id,
    details: { number: order.number, lines: details, ...changed },
  })
}
