import type { GuestCall } from '@mubinflow/contracts'
import type { Ctx } from '../../../../platform/context.ts'
import { listTables } from '../../../floor/index.ts'

const NOTICE = {
  waiter: 'ordering.guest_call',
  bill: 'ordering.guest_bill',
  bill_cash: 'ordering.guest_bill',
  bill_card: 'ordering.guest_bill',
  order: 'ordering.guest_ordered',
} as const satisfies Record<GuestCall['kind'], string>

export type RaisedCall = {
  kind: GuestCall['kind']
  tableId: string
  orderId: string | null
  visitId?: string
}

/**
 * Puts a table on the floor's list and rings the till. One line per table and kind until somebody
 * answers: a second round moves it to now, so that it rings again.
 */
export async function raiseCall(ctx: Ctx, call: RaisedCall, tableName?: string): Promise<void> {
  await ctx.lock(`ordering.guest_call:${ctx.branch}:${call.tableId}`)
  const open = await ctx.tx
    .selectFrom('ordering.guestCall')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where('tableId', '=', call.tableId)
    .where('kind', '=', call.kind)
    .where('doneAt', 'is', null)
    .executeTakeFirst()
  // A guest who presses "the bill" twice asked once.
  if (open && call.kind !== 'order') return
  const id = open?.id ?? ctx.newId()
  if (open) {
    await ctx.tx
      .updateTable('ordering.guestCall')
      .set({ at: ctx.now.toISOString(), orderId: call.orderId })
      .where('id', '=', id)
      .execute()
  } else {
    await ctx.tx
      .insertInto('ordering.guestCall')
      .values({
        id,
        companyId: ctx.companyId,
        branchId: ctx.branch,
        visitId: call.visitId ?? null,
        tableId: call.tableId,
        orderId: call.orderId,
        kind: call.kind,
        at: ctx.now.toISOString(),
      })
      .execute()
  }
  const table = tableName ?? (await listTables(ctx)).find((t) => t.id === call.tableId)?.name ?? ''
  await ctx.notify({
    kind: NOTICE[call.kind],
    permission: 'ordering.take_orders',
    params: { table },
    link: call.orderId ? `/pos/order/${call.orderId}` : '/pos',
    dedupeKey: `ordering.guest_call:${id}:${ctx.now.getTime()}`,
  })
  await ctx.live('ordering', { id })
}
