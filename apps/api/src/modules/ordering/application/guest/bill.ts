import type { BodyOf, FairSplit, fairSplitApi, GuestBill, phoneOrderApi } from '@mubinflow/contracts'
import type { Ctx } from '../../../../platform/context.ts'
import { AppError, conflict, notFound } from '../../../../platform/errors.ts'
import type { PublicCtx } from '../../../../platform/http.ts'
import { createSession, setSessionCookie } from '../../../../platform/session.ts'
import { getBranch, getCompany } from '../../../identity/index.ts'
import {
  heldForBill,
  onlinePayment,
  onlinePaymentsOn,
  otherWays,
  QR_REFERENCE,
  startOnlinePayment,
} from '../../../payments/index.ts'
import { VISIT_HOURS } from '../../domain/guest.ts'
import { dueOf, fairSplit, saveFairSplit, whoseShare } from '../fair-split.ts'
import { assertInCharge, loadState, lockOpenOrder, sumTotals, visibleChecksOf } from '../state.ts'
import { guestBrand, lookOf } from './brand.ts'
import { isCheckPayToken, linkToken, withCheckPayLink, withLink } from './links.ts'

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

/** A link shows either a whole order or, from the code of one bill, that bill alone. */
interface Shown {
  orderId: string
  checkId: string | null
  /** The code of one bill has run out. */
  old: boolean
}

async function withBill<T>(
  ctx: PublicCtx,
  token: string,
  work: (inside: Ctx, shown: Shown) => Promise<T>,
): Promise<T> {
  if (!isCheckPayToken(token)) {
    return withLink(ctx, 'bill', token, (inside, orderId) =>
      work(inside, { orderId, checkId: null, old: false }),
    )
  }
  return withCheckPayLink(ctx, token, async (inside, checkId, { old }) => {
    const found = await inside.tx
      .selectFrom('ordering.guestCheck')
      .select('orderId')
      .where('id', '=', checkId)
      .where('branchId', '=', inside.branch)
      .executeTakeFirst()
    // Split again or joined since it was printed: the staff have the new bill.
    if (!found) throw conflict('check_changed', 'The bill was split again. Ask our staff for the new one')
    return work(inside, { orderId: found.orderId, checkId, old })
  })
}

export function billByLink(ctx: PublicCtx, token: string): Promise<GuestBill> {
  return withBill(ctx, token, async (inside, { orderId, checkId, old }) => {
    const order = await orderRow(inside, orderId)
    const state = await loadState(inside, order)
    const checks = visibleChecksOf(state).filter((c) => !checkId || c.row.id === checkId)
    if (checks.length === 0) {
      throw conflict('check_changed', 'The bill was split again. Ask our staff for the new one')
    }
    const totals = sumTotals(checks)
    // What the order's own deposit covers is not asked of the guest.
    const owed = order.status === 'open' ? checks.reduce((s, c) => s + c.openFils, 0) : 0
    const openFils = Math.max(0, owed - (await heldForBill(inside, orderId)))
    const brand = await guestBrand(inside, { itemIds: state.lines.map((l) => l.menuItemId) })
    const branch = await getBranch(inside)
    const company = await getCompany(inside)
    const invoice = checks.find((c) => c.row.invoiceId)?.row.invoiceId
    const expired = old && openFils > 0
    const canPay = openFils > 0 && !expired && !order.practice && (await onlinePaymentsOn(inside))
    // Instalments and bank pay take a whole amount for one bill, from the code on it.
    const ways = canPay && checkId ? await otherWays(inside) : []
    return {
      name: brand?.name ?? company.name,
      nameAr: brand?.nameAr ?? branch.nameAr,
      brand: lookOf(brand),
      orderNumber: order.number,
      // An old code on a piece of paper shows nothing of what was eaten.
      lines: old
        ? []
        : checks.flatMap((c) =>
            c.lines.map((l) => ({
              name: l.name,
              nameAr: l.nameAr,
              qty: l.qty,
              amountFils: l.amountFils,
              ...(l.soldBy === 'weight' ? { weighed: true } : {}),
            })),
          ),
      totals,
      openFils,
      state: order.status === 'cancelled' ? 'cancelled' : owed > 0 ? 'open' : 'paid',
      payBy: order.status === 'open' ? order.payBy : null,
      dueAt: order.dueAt,
      canPay,
      ...(ways.length
        ? { otherWays: ways.map((w) => ({ id: w.id, name: w.name, asksPhone: w.asksPhone ?? false })) }
        : {}),
      receiptToken: invoice && !old ? await linkToken(inside, 'receipt', invoice) : null,
      ...(expired ? { expired } : {}),
      // An order that waits for its money is paid whole: part of it would start nothing.
      ...(checkId && !order.payBy ? { oneBill: true } : {}),
    }
  })
}

/** What the session of a phone that opened a bill says. */
interface BillSession {
  billOrderId?: string
  billCheckId?: string
  path?: string
}

const billSession = (ctx: Ctx) => {
  const { billOrderId, billCheckId, path } = ctx.actor.data as BillSession
  if (ctx.actor.kind !== 'guest' || !billOrderId || !path) {
    throw new AppError(401, 'unauthenticated', 'Open the link again')
  }
  return { orderId: billOrderId, checkId: billCheckId ?? null, path }
}

/** A short session for paying this one bill. It opens nothing else. */
export function openBill(ctx: PublicCtx, token: string): Promise<{ ok: true }> {
  return withBill(ctx, token, async (inside, { orderId, checkId, old }) => {
    await orderRow(inside, orderId)
    if (old) throw conflict('bill_code_old', 'This code is old. Please ask our staff')
    const expiresAt = new Date(inside.now.getTime() + VISIT_HOURS.shop * 3_600_000)
    const session = await createSession(inside.tx, {
      id: inside.newId(),
      companyId: inside.companyId,
      kind: 'guest',
      subjectId: inside.newId(),
      data: {
        branchId: inside.branch,
        billOrderId: orderId,
        ...(checkId ? { billCheckId: checkId } : {}),
        path: `/bill/${token}`,
      },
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
  const { orderId, checkId, path } = billSession(ctx)
  await assertInCharge(ctx)
  const found = await orderRow(ctx, orderId)
  if (found.payBy && (found.status === 'cancelled' || found.payBy <= ctx.now.toISOString())) {
    throw conflict('not_paid_in_time', 'The order was not paid in time. Please call us')
  }
  const order = await lockOpenOrder(ctx, orderId)
  const state = await loadState(ctx, order)
  if (checkId && !state.checks.some((c) => c.row.id === checkId)) {
    throw conflict('check_changed', 'The bill was split again. Ask our staff for the new one')
  }
  const check = state.checks.find(
    (c) => c.openFils > 0 && c.shares.length > 0 && (!checkId || c.row.id === checkId),
  )
  if (!check) throw conflict('nothing_to_pay', 'There is nothing to pay')
  // Only the code of one bill lets a share be paid: an order waiting for its money starts when all of it is paid.
  const person = checkId && !found.payBy ? input.personId : undefined
  const share = person
    ? await dueOf(ctx, check.row.id, person)
    : checkId && !found.payBy
      ? input.amountFils
      : undefined
  const amountFils = Math.min(share ?? check.openFils, check.openFils)
  const started = await startOnlinePayment(ctx, {
    purpose: 'check',
    checkId: check.row.id,
    // Two phones at one table are two payers: one must not close the other's payment page.
    reference: checkId ? `${QR_REFERENCE}${input.payer ?? ctx.actor.id}` : orderId,
    amountFils,
    tipFils: Math.min(input.tipFils, Math.max(amountFils, 5_000)),
    returnPath: path,
    language: input.language,
    ...(input.provider ? { provider: input.provider } : {}),
    ...(input.phone ? { phone: input.phone } : {}),
  })
  if (person) await whoseShare(ctx, check.row.id, { personId: person, paymentId: started.paymentId })
  return started
}

/** The fair split of the opened bill: only of a bill's own code, which is where a share can be paid. */
export function openedSplit(ctx: Ctx): Promise<FairSplit> {
  return fairSplit(ctx, openedCheck(ctx))
}

export function saveOpenedSplit(ctx: Ctx, plan: BodyOf<typeof fairSplitApi.guestSave>): Promise<FairSplit> {
  return saveFairSplit(ctx, openedCheck(ctx), plan)
}

function openedCheck(ctx: Ctx): string {
  const { checkId } = billSession(ctx)
  if (!checkId) throw notFound('Bill')
  return checkId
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
  return { state: payment.state, ...(payment.returned ? { returned: true } : {}) }
}
