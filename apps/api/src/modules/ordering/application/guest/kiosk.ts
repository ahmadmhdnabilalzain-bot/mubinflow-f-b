import type { KioskBill } from '@mubinflow/contracts'
import type { Ctx } from '../../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../../platform/errors.ts'
import { hasOwnTerminal } from '../../../devices/index.ts'
import { chargeOwnMachine, machinePayment } from '../../../payments/index.ts'
import { payQr } from '../pay-qr.ts'
import { assertInCharge, loadState, sumTotals, visibleChecksOf } from '../state.ts'
import { peekVisit, visitData } from './visit.ts'

/** The order this kiosk visit just made, and the bill of it that is still to pay. */
async function kioskOrder(ctx: Ctx) {
  const data = visitData(ctx)
  if (data.place !== 'kiosk') throw notFound('Bill')
  const visit = await peekVisit(ctx)
  if (!visit?.orderId) throw notFound('Bill')
  const order = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .selectAll()
    .where('id', '=', visit.orderId)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirstOrThrow()
  const checks = visibleChecksOf(await loadState(ctx, order))
  const check = order.status === 'open' ? checks.find((c) => c.openFils > 0) : undefined
  return { data, order, checks, check }
}

export async function kioskBill(ctx: Ctx): Promise<KioskBill> {
  const { data, order, checks, check } = await kioskOrder(ctx)
  if (!check) {
    const paid = order.status !== 'cancelled' && sumTotals(checks).totalFils >= 0
    if (!paid) throw conflict('not_paid_in_time', 'The order was not paid in time. Please order again')
    return { state: 'paid', openFils: 0, url: null, machine: false }
  }
  const machine = data.deviceId ? await hasOwnTerminal(ctx, data.deviceId) : false
  const card = machine ? await machinePayment(ctx, check.row.id) : null
  const state =
    card === 'waiting' ? 'card' : card === 'in_doubt' ? 'ask_staff' : card === 'failed' ? 'declined' : 'open'
  const { url } = await payQr(ctx, check.row.id)
  return { state, openFils: check.openFils, url, machine }
}

export async function kioskCard(ctx: Ctx): Promise<{ ok: true }> {
  await assertInCharge(ctx)
  const { data, check } = await kioskOrder(ctx)
  if (!check) throw conflict('nothing_to_pay', 'There is nothing to pay')
  if (!data.deviceId) throw invalid('no_terminal', 'No card terminal is connected')
  await chargeOwnMachine(ctx, check.row.id, data.deviceId)
  return { ok: true }
}
