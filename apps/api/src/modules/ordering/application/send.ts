import type { BodyOf, orderingApi } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { sendLines } from './kitchen.ts'
import { confirmAllergies, insertLines, linesById, priceLines } from './lines.ts'
import { allergiesOf, markChanged, takeOn, touched } from './shared.ts'
import { lockOpenOrder, type OrderRow } from './state.ts'

const unsentLines = (ctx: Ctx, order: OrderRow) =>
  ctx.tx
    .selectFrom('ordering.orderLine')
    .selectAll()
    .where('orderId', '=', order.id)
    .where('state', '=', 'draft')
    .orderBy('position')
    .execute()

/**
 * Checks unsent lines once more against the guest's allergies, which may have been told after the items were
 * entered.
 */
async function checkAgain(ctx: Ctx, order: OrderRow, ids: readonly string[], yes: boolean): Promise<void> {
  await confirmAllergies(ctx, order, await linesById(ctx, ids), await allergiesOf(ctx, order), yes)
}

export async function send(ctx: Ctx, orderId: string, input: BodyOf<typeof orderingApi.send>): Promise<void> {
  const order = await lockOpenOrder(ctx, orderId)
  const drafts = await unsentLines(ctx, order)
  const ids = input.lineIds
    ? drafts.filter((d) => input.lineIds?.includes(d.id)).map((d) => d.id)
    : drafts.map((d) => d.id)
  if (ids.length === 0) throw conflict('nothing_to_send', 'Everything is already sent')
  await checkAgain(ctx, order, ids, input.confirmAllergy)
  await sendLines(ctx, order, await linesById(ctx, ids), input)
  await touched(ctx, orderId)
}

/** Adds items and, when asked, sends them with whatever else was waiting. One tap, one request. */
export async function addLines(
  ctx: Ctx,
  orderId: string,
  input: BodyOf<typeof orderingApi.addLines>,
): Promise<void> {
  const order = await lockOpenOrder(ctx, orderId)
  if (!order) throw notFound('Order')
  const { lines } = await priceLines(ctx, order, input.lines)
  const added = await insertLines(ctx, order, lines, 'draft')
  await markChanged(ctx, order)
  await takeOn(ctx, order)
  // A table that ordered more is not waiting to pay.
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ billAskedAt: null })
    .where('id', '=', orderId)
    .execute()
  if (input.send) {
    const waiting = (await unsentLines(ctx, order)).map((d) => d.id).filter((id) => !added.includes(id))
    await checkAgain(ctx, order, waiting, input.confirmAllergy)
    await sendLines(ctx, order, await linesById(ctx, [...waiting, ...added]), input)
  }
  await touched(ctx, orderId)
}
