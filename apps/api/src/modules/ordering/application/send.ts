import type { Allergen, BodyOf, orderingApi } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { assertSelling } from '../../identity/index.ts'
import { sendLines } from './kitchen.ts'
import { insertLines, linesById, logAllergyConfirmations, priceLines, repeatRound } from './lines.ts'
import { guestOf, markChanged, takeOn, touched } from './shared.ts'
import { knownAllergies, lockOpenOrder, type OrderRow } from './state.ts'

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
async function confirmAllergies(
  ctx: Ctx,
  order: OrderRow,
  ids: readonly string[],
  confirmed: boolean,
): Promise<void> {
  const guest = await guestOf(ctx, order)
  const known = knownAllergies(order, guest?.allergies.map((a) => a.allergen) ?? [])
  const lines = (await linesById(ctx, ids))
    .map((line) => ({
      line,
      found: (line.allergens as Allergen[]).filter((a) => known.includes(a)),
    }))
    .filter(({ line, found }) => found.some((a) => !line.allergyConflicts.includes(a)))
  if (lines.length === 0) return
  if (!confirmed) {
    throw conflict('allergy', 'This contains something the guest is allergic to', {
      lines: lines.map(({ line, found }) => ({
        lineId: line.id,
        menuItemId: line.menuItemId,
        name: line.name,
        nameAr: line.nameAr,
        allergens: found,
      })),
    })
  }
  for (const { line, found } of lines) {
    await ctx.tx
      .updateTable('ordering.orderLine')
      .set({ allergyConflicts: found, allergyConfirmedBy: ctx.actor.name })
      .where('id', '=', line.id)
      .execute()
  }
  await logAllergyConfirmations(
    ctx,
    order,
    lines.map(({ line, found }) => ({ name: line.name, conflicts: found })),
    ctx.actor.name,
  )
}

export async function send(ctx: Ctx, orderId: string, input: BodyOf<typeof orderingApi.send>): Promise<void> {
  await assertSelling(ctx)
  const order = await lockOpenOrder(ctx, orderId)
  const drafts = await unsentLines(ctx, order)
  const ids = input.lineIds
    ? drafts.filter((d) => input.lineIds?.includes(d.id)).map((d) => d.id)
    : drafts.map((d) => d.id)
  if (ids.length === 0) throw conflict('nothing_to_send', 'Everything is already sent')
  await confirmAllergies(ctx, order, ids, input.confirmAllergy)
  await sendLines(ctx, order, await linesById(ctx, ids), input)
  await touched(ctx, orderId)
}

/** The same again at today's prices, sent to the kitchen or bar at once. For a bar that repeats a round with one tap. */
export async function repeatAndSend(ctx: Ctx, orderId: string): Promise<void> {
  const order = await lockOpenOrder(ctx, orderId)
  await repeatRound(ctx, order)
  await takeOn(ctx, order)
  const ids = (await unsentLines(ctx, order)).map((d) => d.id)
  await sendLines(ctx, order, await linesById(ctx, ids))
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
    await confirmAllergies(ctx, order, waiting, false)
    await sendLines(ctx, order, await linesById(ctx, [...waiting, ...added]), input)
  }
  await touched(ctx, orderId)
}
