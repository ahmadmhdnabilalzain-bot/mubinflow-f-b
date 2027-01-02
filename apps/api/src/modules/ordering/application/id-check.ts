import type { BodyOf, orderingApi, ServeKind } from '@mubinflow/contracts'
import { SERVING } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { conflict } from '../../../platform/errors.ts'
import { mayServe, recordIdCheck } from '../../compliance/index.ts'
import { touched } from './shared.ts'
import { type LineRow, lockOpenOrder, type OrderRow, partsOf } from './state.ts'

/** The age a line asks of whoever has it, and what for. Nothing for most things. */
export function ageAsked(line: LineRow): { minAge: number; kind: ServeKind } | null {
  const shisha =
    line.itemType === 'shisha' ||
    line.prepArea === 'shisha' ||
    partsOf(line).some((p) => p.prepArea === 'shisha')
  const kind: ServeKind = line.containsAlcohol ? 'alcohol' : 'shisha'
  const minAge = line.minAge ?? (shisha ? SERVING.shisha.minAge : null)
  return minAge === null ? null : { minAge, kind }
}

/**
 * Stops staff from sending alcohol or shisha to an order nobody has answered the ID question for. Asked once: a
 * later round for the same people goes straight through.
 */
export function assertIdChecked(ctx: Ctx, order: OrderRow, lines: readonly LineRow[]): void {
  if (ctx.actor.kind !== 'user') return
  const asked = lines.flatMap((l) => ageAsked(l) ?? []).toSorted((a, b) => b.minAge - a.minAge)[0]
  if (!asked || (order.idCheckedAge ?? 0) >= asked.minAge) return
  throw conflict('id_check', 'Check the ID first', asked)
}

/** The answer to the ID question. It goes into the compliance log, which inspectors may ask for. */
export async function answerIdCheck(
  ctx: Ctx,
  orderId: string,
  input: BodyOf<typeof orderingApi.idCheck>,
): Promise<void> {
  const order = await lockOpenOrder(ctx, orderId)
  // Nobody is served while practising, so the log for inspectors stays as it is.
  if (!order.practice) await recordIdCheck(ctx, { ...input, orderRef: `#${order.number}` })
  if (input.outcome === 'passed') {
    // The age the prompt named: the branch's for the kind, or a higher one a line on the order asks.
    const { minAge } = await mayServe(ctx, { kind: input.kind })
    const lines = await ctx.tx
      .selectFrom('ordering.orderLine')
      .select(['minAge', 'containsAlcohol'])
      .where('orderId', '=', orderId)
      .execute()
    const asked = lines
      .filter((l) => l.containsAlcohol === (input.kind === 'alcohol'))
      .map((l) => l.minAge ?? 0)
    await ctx.tx
      .updateTable('ordering.guestOrder')
      .set({
        idCheckedAge: Math.max(order.idCheckedAge ?? 0, minAge, ...asked),
        idCheckedBy: ctx.actor.name,
      })
      .where('id', '=', orderId)
      .execute()
  }
  await ctx.audit(input.outcome === 'passed' ? 'ordering.id_checked' : 'ordering.id_refused', {
    entity: 'order',
    entityId: orderId,
    details: { number: order.number, by: ctx.actor.name },
  })
  await touched(ctx, orderId)
}

/**
 * An ID somebody else already looked at for the people of this order, such as at the door. The compliance log has
 * that one check; this only keeps the till from asking again, under the name of who looked.
 */
export async function carryIdCheck(
  ctx: Ctx,
  orderId: string,
  seen: { age: number; by: string },
): Promise<void> {
  const order = await lockOpenOrder(ctx, orderId)
  if ((order.idCheckedAge ?? 0) >= seen.age) return
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ idCheckedAge: seen.age, idCheckedBy: seen.by })
    .where('id', '=', orderId)
    .execute()
  await touched(ctx, orderId)
}
