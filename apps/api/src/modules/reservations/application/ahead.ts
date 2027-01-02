import type { BodyOf, OrderAhead, reservationsApi } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid } from '../../../platform/errors.ts'
import { listTables } from '../../floor/index.ts'
import {
  aheadMenu,
  aheadOrder,
  moveAheadOrder,
  payAheadOrder,
  placeAheadOrder,
  withdrawAheadOrder,
} from '../../ordering/index.ts'
import { takesOnline } from '../../payments/index.ts'
import type { Row } from '../infrastructure/mapping.ts'
import { loadRules } from './rules.ts'
import { keepMinimum } from './terms.ts'

const MINUTE = 60_000
/** The least notice the kitchen gets, and how long after the booked time food may still be asked for. */
const NOTICE_MINUTES = 20
const AFTER_MINUTES = 60

interface Rule {
  freeHours: number | null
  acceptedAt: string
}
const ruleOf = (row: Row) => (row.aheadRule as Rule | null) ?? null

export async function canOrderAhead(ctx: Ctx, row: Row): Promise<boolean> {
  return (
    row.status === 'booked' &&
    // The table itself is paid for first.
    row.payBy === null &&
    Date.parse(row.startsAt) - NOTICE_MINUTES * MINUTE > ctx.now.getTime() &&
    (await loadRules(ctx)).orderAhead &&
    (await takesOnline(ctx))
  )
}

const window = (ctx: Ctx, row: Row) => {
  const start = Date.parse(row.startsAt)
  return {
    earliest: Math.max(start, ctx.now.getTime() + NOTICE_MINUTES * MINUTE),
    latest: Math.max(start, ctx.now.getTime() + NOTICE_MINUTES * MINUTE) + AFTER_MINUTES * MINUTE,
  }
}

function within(ctx: Ctx, row: Row, readyAt: string): string {
  const { earliest, latest } = window(ctx, row)
  const at = Date.parse(readyAt)
  if (at < earliest || at > latest) throw invalid('ready_time', 'Choose a time in the range shown')
  return new Date(at).toISOString()
}

export async function orderAheadView(ctx: Ctx, row: Row): Promise<OrderAhead> {
  const { earliest, latest } = window(ctx, row)
  const order = row.aheadOrderId ? await aheadOrder(ctx, row.aheadOrderId) : null
  const open = await canOrderAhead(ctx, row)
  if (!open && !order) throw conflict('ahead_off', 'Ordering ahead is not open for this booking')
  const rule = ruleOf(row)
  return {
    menu: await aheadMenu(ctx),
    earliest: new Date(earliest).toISOString(),
    latest: new Date(latest).toISOString(),
    freeHours: order?.state === 'paid' && rule ? rule.freeHours : (await loadRules(ctx)).aheadFreeHours,
    order,
  }
}

export async function sendAhead(
  ctx: Ctx,
  row: Row,
  input: BodyOf<typeof reservationsApi.myOrderSend>,
  returnPath: string,
): Promise<{ payUrl: string }> {
  if (!(await canOrderAhead(ctx, row))) {
    throw conflict('ahead_off', 'Ordering ahead is not open for this booking')
  }
  if (row.aheadOrderId) {
    const before = await aheadOrder(ctx, row.aheadOrderId)
    if (before.state === 'paid') throw conflict('ahead_paid', 'You have already ordered ahead')
    // An order left unpaid is replaced by what the guest chose now.
    if (before.state === 'unpaid') await withdrawAheadOrder(ctx, row.aheadOrderId)
  }
  const rules = await loadRules(ctx)
  const names = (await listTables(ctx)).filter((t) => row.tableIds.includes(t.id)).map((t) => t.name)
  const made = await placeAheadOrder(ctx, {
    lines: input.lines,
    readyAt: within(ctx, row, input.readyAt),
    customerName: [row.name, names.join(', ')].filter(Boolean).join(' · '),
    phone: row.phone,
    allergic: row.allergies as never,
    payBy: new Date(ctx.now.getTime() + rules.holdMinutes * MINUTE).toISOString(),
  })
  await ctx.tx
    .updateTable('reservations.reservation')
    .set({
      aheadOrderId: made.orderId,
      aheadRule: JSON.stringify({ freeHours: rules.aheadFreeHours, acceptedAt: ctx.now.toISOString() }),
    })
    .where('id', '=', row.id)
    .execute()
  return payAheadOrder(ctx, made.orderId, returnPath, input.language)
}

export async function retimeAhead(ctx: Ctx, row: Row, readyAt: string): Promise<void> {
  if (!row.aheadOrderId || row.status !== 'booked') {
    throw conflict('ahead_off', 'Ordering ahead is not open for this booking')
  }
  await moveAheadOrder(ctx, row.aheadOrderId, within(ctx, row, readyAt))
}

/** The bill ahead was paid: it counts towards what the table agreed to spend. */
export async function noteAheadPaid(ctx: Ctx, orderId: string, totalFils: number): Promise<void> {
  const row = await ctx.tx
    .updateTable('reservations.reservation')
    .set({ aheadFils: totalFils })
    .where('aheadOrderId', '=', orderId)
    .returningAll()
    .executeTakeFirst()
  if (!row) return
  await keepMinimum(ctx, row)
  await ctx.live('reservations', { id: row.id })
}

/**
 * A booking that is off takes its food with it. Money goes back when the venue cancels, or within the rule the guest
 * accepted; a person gives it back, and is told how much.
 */
export async function endAhead(ctx: Ctx, row: Row, action: 'cancel' | 'no_show'): Promise<void> {
  if (!row.aheadOrderId) return
  const order = await aheadOrder(ctx, row.aheadOrderId)
  if (order.state === 'cancelled') return
  const { started } = await withdrawAheadOrder(ctx, row.aheadOrderId)
  if (order.state !== 'paid') return
  const hours = ruleOf(row)?.freeHours ?? null
  const inTime = hours !== null && ctx.now.getTime() <= Date.parse(row.startsAt) - hours * 60 * MINUTE
  const due = action === 'cancel' && (ctx.actor.kind !== 'guest' || inTime)
  if (!due && !started) return
  await ctx.notify({
    kind: due ? 'reservations.ahead_to_return' : 'reservations.ahead_started',
    severity: 'warning',
    permission: due ? 'payments.refund' : 'reservations.manage',
    params: { name: row.name, amountFils: order.totalFils },
    link: '/money/invoices',
    dedupeKey: `reservations.ahead:${row.id}`,
  })
}
