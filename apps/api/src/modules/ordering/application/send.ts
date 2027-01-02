import type { BodyOf, orderingApi } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { assertSelling } from '../../identity/index.ts'
import { sendLines } from './kitchen.ts'
import { confirmAllergies, insertLines, linesById, notYetTaken, priceLines, repeatRound } from './lines.ts'
import { settlePrices } from './saved-prices.ts'
import { allergiesOf, takeOn, touched } from './shared.ts'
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
  await assertSelling(ctx)
  const order = await lockOpenOrder(ctx, orderId)
  const drafts = await unsentLines(ctx, order)
  const ids = input.lineIds
    ? drafts.filter((d) => input.lineIds?.includes(d.id)).map((d) => d.id)
    : drafts.map((d) => d.id)
  if (ids.length === 0) throw conflict('nothing_to_send', 'Everything is already sent')
  await settlePrices(ctx, order, await linesById(ctx, ids), input)
  await checkAgain(ctx, order, ids, input.confirmAllergy)
  await sendLines(ctx, order, await linesById(ctx, ids), { ...input, askId: true })
  await touched(ctx, orderId)
}

/** The same again at today's prices, sent to the kitchen or bar at once. For a bar that repeats a round with one tap. */
export async function repeatAndSend(ctx: Ctx, orderId: string): Promise<void> {
  const order = await lockOpenOrder(ctx, orderId)
  await repeatRound(ctx, order, false)
  await takeOn(ctx, order)
  const ids = (await unsentLines(ctx, order)).map((d) => d.id)
  // One tap has no room for a question: what needs one is refused here, and asked on the order's own screen.
  await settlePrices(ctx, order, await linesById(ctx, ids), {})
  await checkAgain(ctx, order, ids, false)
  await sendLines(ctx, order, await linesById(ctx, ids), { askId: true })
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
  // Read under the order's lock, so two copies of one request cannot both find nothing taken.
  const fresh = await notYetTaken(ctx, input.lines)
  let added: string[] = []
  if (fresh.length > 0) {
    const { lines } = await priceLines(ctx, order, fresh)
    added = await insertLines(ctx, order, lines, 'draft')
    await takeOn(ctx, order)
  }
  if (input.send) {
    const waiting = (await unsentLines(ctx, order)).map((d) => d.id).filter((id) => !added.includes(id))
    await settlePrices(ctx, order, await linesById(ctx, waiting), input)
    await checkAgain(ctx, order, waiting, input.confirmAllergy)
    await sendLines(ctx, order, await linesById(ctx, [...waiting, ...added]), { ...input, askId: true })
  }
  await touched(ctx, orderId)
}
