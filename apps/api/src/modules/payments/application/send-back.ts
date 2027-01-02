import type { Ctx } from '../../../platform/context.ts'
import { AppError } from '../../../platform/errors.ts'
import { companyNamed } from '../infrastructure/registry.ts'
import { lockCheckMoney } from './money.ts'
import { outstanding } from './owed.ts'
import { partsToGive } from './owed-refunds.ts'
import { holdRefund, stableId, viaGateway, writeRefund } from './refunds.ts'

/** How long a company that does not answer is asked again before a person is told. */
const GIVE_UP_HOURS = 24

/**
 * Sends owed online money back through the company it came from. Safe to run again: the refund number stays the
 * same, and a company that is not known to pay a repeated number once is asked only once.
 */
export async function sendBack(ctx: Ctx, owedId: string): Promise<void> {
  const row = await ctx.tx
    .selectFrom('payments.owedRefund')
    .select(['checkId', 'byItself', 'at'])
    .where('id', '=', owedId)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!row?.byItself) return
  await lockCheckMoney(ctx, row.checkId)
  const [owed] = await outstanding(ctx, { id: owedId })
  if (!owed) return
  const tooLate = ctx.now.getTime() - Date.parse(row.at) >= GIVE_UP_HOURS * 3_600_000
  for (const part of await partsToGive(ctx, owed)) {
    if (part.source.method !== 'online') continue
    const request = {
      requestId: owedId,
      reason: owed.reason,
      creditNoteId: owed.creditNoteId,
      cardDone: false,
    }
    const refundId = await stableId(ctx, owedId, part.source.id)
    let answer: { ref?: string; problem?: string }
    try {
      answer = await viaGateway(ctx, part.source, refundId, part.amountFils)
    } catch (error) {
      if (!(error instanceof AppError)) throw error
      answer = { problem: 'refund_refused' }
    }
    if (answer.ref !== undefined) {
      await writeRefund(ctx, part, request, { shiftId: null, providerRef: answer.ref })
      continue
    }
    const askAgain =
      answer.problem === 'gateway_unreachable' &&
      !tooLate &&
      companyNamed(part.source.provider ?? '')?.can.repeatableRefunds
    // Held, it is a payment in doubt: a person is told, and asks again or records what the company says.
    if (!askAgain) await holdRefund(ctx, part, request, refundId, answer.problem ?? 'refund_refused')
  }
  await ctx.live('payments', { id: row.checkId })
}

/** Runs every minute: what has not been sent yet is asked again. */
export async function sendBackDue(ctx: Ctx): Promise<void> {
  const mine = await ctx.tx
    .selectFrom('payments.owedRefund')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where('byItself', '=', true)
    .execute()
  if (mine.length === 0) return
  const byItself = new Set(mine.map((r) => r.id))
  for (const owed of await outstanding(ctx)) {
    if (byItself.has(owed.id)) await sendBack(ctx, owed.id)
  }
}

export interface RefundState {
  fils: number
  /** problem: it could not be sent by itself and waits for a person. */
  state: 'sending' | 'sent' | 'problem'
  sentAt: string | null
}

/** Where the money of an invoice's automatic refunds really is. Null: nothing was to be sent. */
export async function refundOfInvoice(ctx: Ctx, invoiceId: string): Promise<RefundState | null> {
  const rows = await ctx.tx
    .selectFrom('payments.owedRefund')
    .select(['id', 'amountFils'])
    .where('invoiceId', '=', invoiceId)
    .where('byItself', '=', true)
    .where('amountFils', '>', 0)
    .execute()
  if (rows.length === 0) return null
  const ids = rows.map((r) => r.id)
  const fils = rows.reduce((sum, r) => sum + r.amountFils, 0)
  const sent = await ctx.tx
    .selectFrom('payments.refund')
    .select(['amountFils', 'at'])
    .where('requestId', 'in', ids)
    .execute()
  if (sent.reduce((sum, r) => sum + r.amountFils, 0) >= fils) {
    const last =
      sent
        .map((r) => new Date(r.at).toISOString())
        .toSorted()
        .at(-1) ?? null
    return { fils, state: 'sent', sentAt: last }
  }
  const held = await ctx.tx
    .selectFrom('payments.attempt')
    .select('id')
    .where('kind', '=', 'refund')
    .where('state', '=', 'in_doubt')
    .where('referenceId', 'in', ids)
    .executeTakeFirst()
  return { fils, state: held ? 'problem' : 'sending', sentAt: null }
}
