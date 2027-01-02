import type { Ctx } from '../../../platform/context.ts'
import { conflict } from '../../../platform/errors.ts'
import { takeDeposit } from '../../payments/index.ts'
import { touched } from './shared.ts'
import { lockOpenOrder } from './state.ts'

/**
 * Money held for one order before its bill, such as for a cake ordered for Saturday. Payments books it, and offers
 * it first when this order is paid.
 */
export async function takeOrderDeposit(
  ctx: Ctx,
  orderId: string,
  input: { paymentId: string; method: 'cash' | 'card' | 'bank_transfer'; amountFils: number },
): Promise<void> {
  const order = await lockOpenOrder(ctx, orderId)
  if (order.practice) throw conflict('practice_no_money', 'A practice order takes no money')
  await takeDeposit(ctx, {
    ...input,
    orderId,
    guestId: order.guestId,
    detail: [`#${order.number}`, order.customerName].filter(Boolean).join(' '),
  })
  await touched(ctx, orderId)
}
