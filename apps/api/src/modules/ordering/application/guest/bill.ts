import type { BodyOf, GuestBill, phoneOrderApi } from '@mubinflow/contracts'
import type { Ctx } from '../../../../platform/context.ts'
import { AppError, conflict, notFound } from '../../../../platform/errors.ts'
import type { PublicCtx } from '../../../../platform/http.ts'
import { createSession, setSessionCookie } from '../../../../platform/session.ts'
import { getBranch, getCompany } from '../../../identity/index.ts'
import { onlinePayment, onlinePaymentsOn, startOnlinePayment } from '../../../payments/index.ts'
import { VISIT_HOURS } from '../../domain/guest.ts'
import { assertInCharge, loadState, lockOpenOrder, sumTotals, visibleChecksOf } from '../state.ts'
import { guestBrand, lookOf } from './brand.ts'
import { linkToken, withLink } from './links.ts'

const orderRow = async (ctx: Ctx, orderId: string) => {
  const row = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .selectAll()
    .where('id', '=', orderId)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!row) throw notFound('Bill')
  return row
}

export function billByLink(ctx: PublicCtx, token: string): Promise<GuestBill> {
  return withLink(ctx, 'bill', token, async (inside, orderId) => {
    const order = await orderRow(inside, orderId)
    const state = await loadState(inside, order)
    const checks = visibleChecksOf(state)
    const totals = sumTotals(checks)
    const openFils = order.status === 'open' ? checks.reduce((s, c) => s + c.openFils, 0) : 0
    const brand = await guestBrand(inside, { itemIds: state.lines.map((l) => l.menuItemId) })
    const branch = await getBranch(inside)
    const company = await getCompany(inside)
    const invoice = checks.find((c) => c.row.invoiceId)?.row.invoiceId
    return {
      name: brand?.name ?? company.name,
      nameAr: brand?.nameAr ?? branch.nameAr,
      brand: lookOf(brand),
      orderNumber: order.number,
      lines: checks.flatMap((c) =>
        c.lines.map((l) => ({ name: l.name, nameAr: l.nameAr, qty: l.qty, amountFils: l.amountFils })),
      ),
      totals,
      openFils,
      state: order.status === 'cancelled' ? 'cancelled' : openFils > 0 ? 'open' : 'paid',
      payBy: order.status === 'open' ? order.payBy : null,
      dueAt: order.dueAt,
      canPay: openFils > 0 && (await onlinePaymentsOn(inside)),
      receiptToken: invoice ? await linkToken(inside, 'receipt', invoice) : null,
    }
  })
}

/** What the session of a phone that opened a bill says. */
interface BillSession {
  billOrderId?: string
  path?: string
}

const billSession = (ctx: Ctx) => {
  const { billOrderId, path } = ctx.actor.data as BillSession
  if (ctx.actor.kind !== 'guest' || !billOrderId || !path) {
    throw new AppError(401, 'unauthenticated', 'Open the link again')
  }
  return { orderId: billOrderId, path }
}

/** A short session for paying this one bill. It opens nothing else. */
export function openBill(ctx: PublicCtx, token: string): Promise<{ ok: true }> {
  return withLink(ctx, 'bill', token, async (inside, orderId) => {
    await orderRow(inside, orderId)
    const expiresAt = new Date(inside.now.getTime() + VISIT_HOURS.shop * 3_600_000)
    const session = await createSession(inside.tx, {
      id: inside.newId(),
      companyId: inside.companyId,
      kind: 'guest',
      subjectId: inside.newId(),
      data: { branchId: inside.branch, billOrderId: orderId, path: `/bill/${token}` },
      expiresAt,
    })
    setSessionCookie(ctx.reply, 'guest', session, expiresAt, ctx.request.protocol === 'https')
    return { ok: true as const }
  })
}

export async function payOpenedBill(
  ctx: Ctx,
  input: BodyOf<typeof phoneOrderApi.payBill>,
): Promise<{ paymentId: string; payUrl: string }> {
  const { orderId, path } = billSession(ctx)
  await assertInCharge(ctx)
  const found = await orderRow(ctx, orderId)
  if (found.payBy && (found.status === 'cancelled' || found.payBy <= ctx.now.toISOString())) {
    throw conflict('not_paid_in_time', 'The order was not paid in time. Please call us')
  }
  const order = await lockOpenOrder(ctx, orderId)
  const state = await loadState(ctx, order)
  const check = state.checks.find((c) => c.openFils > 0 && c.shares.length > 0)
  if (!check) throw conflict('nothing_to_pay', 'There is nothing to pay')
  return startOnlinePayment(ctx, {
    purpose: 'check',
    checkId: check.row.id,
    reference: orderId,
    amountFils: check.openFils,
    tipFils: Math.min(input.tipFils, Math.max(check.openFils, 5_000)),
    returnPath: path,
    language: input.language,
  })
}

/** Coming back from the payment page proves nothing, so the payment company is asked. */
export async function checkOpenedBillPayment(ctx: Ctx, paymentId: string) {
  const { orderId } = billSession(ctx)
  const payment = await onlinePayment(ctx, paymentId)
  const ours = await ctx.tx
    .selectFrom('ordering.guestCheck')
    .select('id')
    .where('orderId', '=', orderId)
    .where('id', '=', payment.checkId ?? orderId)
    .executeTakeFirst()
  if (!ours) throw notFound('Payment')
  return { state: payment.state }
}
