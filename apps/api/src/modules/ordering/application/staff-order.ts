import type { AddLinesInput, OpenOrderInput, Order } from '@mubinflow/contracts'
import { AddLinesInput as AddLines } from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { openOrder } from './orders.ts'
import { addLines } from './send.ts'
import { orderView } from './view.ts'

export type StaffOrderInput = Pick<
  z.input<typeof OpenOrderInput>,
  'channel' | 'tableIds' | 'covers' | 'customerName' | 'phone' | 'note' | 'dueAt'
> & {
  guestId?: string | null
  lines: AddLinesInput['lines']
  /** To the kitchen at once. Off for things nobody cooks, such as a day pass. */
  send?: boolean
  /** To be paid by then, or the order is given up, as a shop order that is paid first. */
  payBy?: string | null
}

/**
 * An order another module puts together for a member of staff, such as a buffet party or a collected cake. It is an
 * ordinary order: it is paid, refunded and booked like any other.
 */
export async function placeStaffOrder(ctx: Ctx, input: StaffOrderInput): Promise<Order> {
  const { lines, send, payBy, ...about } = input
  const { order } = await openOrder(ctx, about)
  await addLines(ctx, order.id, AddLines.parse({ lines, send: send ?? false }))
  if (payBy) {
    await ctx.tx.updateTable('ordering.guestOrder').set({ payBy }).where('id', '=', order.id).execute()
  }
  return orderView(ctx, order.id)
}
