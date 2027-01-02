import type { Ctx } from '../../../platform/context.ts'

/** A guest ordered from their phone: every till shows it until somebody of the staff looks at the order. */
export async function tellFloor(ctx: Ctx, orderId: string): Promise<void> {
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ guestNewsAt: ctx.now.toISOString() })
    .where('id', '=', orderId)
    .execute()
}
