import type { RefundResult } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { printReceipt } from '../../devices/index.ts'
import { checkForPayment, reopenCheck, settleReopened } from '../../ordering/index.ts'
import { getInvoice, issueCreditNote } from '../../tax/index.ts'
import { allowAmount } from './limits.ts'
import { lockCheckMoney } from './money.ts'
import { checkOfInvoice, saveReceipt } from './receipts.ts'
import { done, give, plan, sourcesWhere } from './refunds.ts'
import { tillSettings } from './settings.ts'

type ReopenGuard = (ctx: Ctx, orderId: string) => Promise<void>
const reopenGuards = new Map<string, ReopenGuard>()

/** A module that keeps something tied to a closed bill, such as a debt, refuses to have it opened again. */
export function guardReopen(name: string, guard: ReopenGuard): void {
  reopenGuards.set(name, guard)
}

/** Refuses what must not change a bill that another module keeps something against. */
export async function assertBillFree(ctx: Ctx, orderId: string | null): Promise<void> {
  if (!orderId) return
  for (const guard of reopenGuards.values()) await guard(ctx, orderId)
}

/**
 * Opens the bill of an invoice again. The invoice stays as it was: a credit note takes all of it back now, and
 * closing the bill issues a new one. The money taken stays on the bill.
 */
export async function reopen(
  ctx: Ctx,
  invoiceId: string,
  reason: string,
): Promise<{ checkId: string; orderId: string }> {
  const checkId = await checkOfInvoice(ctx, invoiceId)
  await lockCheckMoney(ctx, checkId)
  const { invoice, creditNotes } = await getInvoice(ctx, invoiceId)
  // Also the second time: a re-opened invoice has its credit note.
  if (creditNotes.length > 0) {
    throw conflict('already_credited', 'Money of this bill was given back or it was opened already')
  }
  // A delivery app took that money and pays it out by its own figures.
  if (invoice.payments.some((p) => p.method === 'aggregator')) {
    throw conflict('not_for_delivery_app', 'A delivery app bill cannot be opened again')
  }
  const check = await checkForPayment(ctx, checkId)
  if (!check) throw notFound('Check')
  for (const guard of reopenGuards.values()) await guard(ctx, check.orderId)
  const orderId = await reopenCheck(ctx, checkId, invoiceId)
  await issueCreditNote(ctx, { invoiceId, reason })
  await ctx.tx
    .insertInto('payments.reopenedInvoice')
    .values({ id: invoiceId, companyId: ctx.companyId, branchId: ctx.branch, at: ctx.now.toISOString() })
    .execute()
  await ctx.audit('payments.reopened', {
    entity: 'invoice',
    entityId: invoiceId,
    details: { number: invoice.number, totalFils: invoice.totals.totalFils, reason },
  })
  return { checkId, orderId }
}

/** Closes a corrected bill with its new invoice. Asked again, it answers with the same one. */
export async function settle(ctx: Ctx, checkId: string): Promise<string | null> {
  await lockCheckMoney(ctx, checkId)
  const before = await checkForPayment(ctx, checkId)
  if (!before) throw notFound('Check')
  const invoiceId = await settleReopened(ctx, checkId)
  if (invoiceId && before.status !== 'paid') {
    await saveReceipt(ctx, checkId, invoiceId)
    await printReceipt(ctx, { invoiceId })
  }
  return invoiceId
}

/** Gives back what a corrected bill no longer needs, newest payment first, and closes it. */
export async function giveBackExcess(
  ctx: Ctx,
  checkId: string,
  input: { refundId: string; cardDone: boolean },
): Promise<RefundResult & { invoiceId: string | null }> {
  await lockCheckMoney(ctx, checkId)
  const check = await checkForPayment(ctx, checkId)
  if (!check) throw notFound('Check')
  const before = await done(ctx, input.refundId)
  if (before) return { ...before, invoiceId: check.invoiceId }

  const sources = check.reopened ? await sourcesWhere(ctx, { checkId }) : []
  // What the payment company has not confirmed may already be on its way.
  const pending = await ctx.tx
    .selectFrom('payments.attempt')
    .select('amountFils')
    .where('kind', '=', 'refund')
    .where('state', '=', 'in_doubt')
    .where('reference', 'in', sources.length ? sources.map((s) => s.id) : [''])
    .execute()
  const excess = -check.openFils - pending.reduce((s, p) => s + p.amountFils, 0)
  if (!check.reopened || excess <= 0) throw conflict('nothing_left', 'Nothing is to be given back')

  const parts = plan(sources, excess, false)
  // The limit on money back holds here too, counted over the whole bill.
  const already = sources.reduce((s, p) => s + p.amountFils - p.leftFils, 0)
  await allowAmount(ctx, already + excess, (await tillSettings(ctx)).refundLimitFils, 'payments.refund_large')
  const result = await give(ctx, parts, {
    requestId: input.refundId,
    reason: 'Bill corrected',
    creditNoteId: null,
    cardDone: input.cardDone,
  })
  const after = await checkForPayment(ctx, checkId)
  const invoiceId = after && after.openFils === 0 ? await settle(ctx, checkId) : null
  return {
    creditNoteId: null,
    totalFils: parts.reduce((s, p) => s + p.amountFils, 0),
    ...result,
    invoiceId,
  }
}
