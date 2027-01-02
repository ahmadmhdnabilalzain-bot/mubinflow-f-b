import type { Attempt } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { applyPayment, checkForPayment } from '../../ordering/index.ts'
import { type AttemptRow, attemptRow, finish, moneyOf, received } from './attempts.ts'
import { findPayment, lockCheckMoney } from './money.ts'
import { giveUp } from './online.ts'
import { saveReceipt } from './receipts.ts'
import { giveBackReceived, retryRefund } from './refunds.ts'

/**
 * Payments that are not settled: held for a terminal or a guest's page, and those in doubt. For one check, or all
 * that a person has to decide about.
 */
export async function attemptViews(ctx: Ctx, of: { checkId: string } | 'doubts'): Promise<Attempt[]> {
  let query = ctx.tx
    .selectFrom('payments.attempt')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .orderBy('startedAt')
  query =
    of === 'doubts'
      ? query.where('state', '=', 'in_doubt')
      : query.where('checkId', '=', of.checkId).where('state', 'in', ['waiting', 'in_doubt'])
  const rows = await query.execute()
  const views: Attempt[] = []
  for (const row of rows) views.push(await viewOf(ctx, row))
  return views
}

async function viewOf(ctx: Ctx, row: AttemptRow): Promise<Attempt> {
  const check = row.checkId ? await checkForPayment(ctx, row.checkId) : null
  return {
    id: row.id,
    kind: row.kind as Attempt['kind'],
    method: row.method as Attempt['method'],
    state: row.state as Attempt['state'],
    problem: row.problem,
    received: row.kind === 'charge' && !!(await findPayment(ctx, row.id)),
    amountFils: row.amountFils,
    tipFils: row.tipFils,
    startedAt: row.startedAt,
    by: row.takenByName,
    provider: row.provider,
    about: check ? [check.orderNumber, ...check.tableNames].join(' · ') : null,
    checkId: row.checkId,
    openFils: check?.openFils ?? null,
    buyer: check?.buyer ?? null,
    buyerAddressMissing: check?.buyerAddressMissing ?? false,
  }
}

export const countDoubts = async (ctx: Ctx) =>
  (
    await ctx.tx
      .selectFrom('payments.attempt')
      .select((eb) => eb.fn.countAll<string>().as('n'))
      .where('branchId', '=', ctx.branch)
      .where('state', '=', 'in_doubt')
      .executeTakeFirstOrThrow()
  ).n

async function lockedAttempt(ctx: Ctx, id: string): Promise<AttemptRow> {
  const seen = await attemptRow(ctx, id)
  if (!seen || seen.branchId !== ctx.branch) throw notFound('Payment')
  if (seen.checkId) await lockCheckMoney(ctx, seen.checkId)
  return ctx.tx
    .selectFrom('payments.attempt')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirstOrThrow()
}

const wrong = () => conflict('decision_not_possible', 'That is not possible for this payment')

/** A person decides about a payment in doubt. */
export async function resolve(
  ctx: Ctx,
  id: string,
  decision: 'taken' | 'not_taken' | 'apply' | 'refund',
): Promise<Attempt['state']> {
  const attempt = await lockedAttempt(ctx, id)
  if (attempt.state !== 'in_doubt') throw conflict('already_decided', 'This was already decided')
  await ctx.audit('payments.doubt_decided', {
    entity: 'payment',
    entityId: id,
    details: { decision, amountFils: attempt.amountFils, tipFils: attempt.tipFils },
  })

  if (attempt.kind === 'refund') {
    if (decision !== 'taken' && decision !== 'refund') throw wrong()
    await retryRefund(ctx, attempt, decision === 'taken')
  } else if (await findPayment(ctx, id)) {
    // The money arrived and is on no bill.
    if (decision === 'apply') await applyReceived(ctx, attempt)
    else if (decision === 'refund') await giveBackReceived(ctx, attempt)
    else throw wrong()
  } else if (decision === 'not_taken') {
    await finish(ctx, attempt, 'failed')
  } else if (decision === 'taken') {
    // Online money counts only when the payment company says so.
    if (attempt.method !== 'card') throw invalid('only_gateway', 'The payment company must confirm this')
    await received(ctx, attempt)
  } else {
    throw wrong()
  }
  return ((await attemptRow(ctx, id)) as AttemptRow).state as Attempt['state']
}

/** Puts money that is already written down on the bill it was meant for. */
async function applyReceived(ctx: Ctx, attempt: AttemptRow): Promise<void> {
  const money = moneyOf(attempt)
  if (!money.checkId) throw wrong()
  const check = await checkForPayment(ctx, money.checkId)
  if (!check || check.openFils < money.amountFils) {
    throw conflict('does_not_fit', 'The bill no longer has room for this payment. Give it back')
  }
  const { invoiceId } = await applyPayment(ctx, money.checkId, {
    paymentId: money.paymentId,
    method: money.method,
    amountFils: money.amountFils,
    tipFils: money.tipFils,
  })
  if (invoiceId) await saveReceipt(ctx, money.checkId, invoiceId)
  await finish(ctx, attempt, 'paid')
}

/** Closes a guest's payment page so that the money can be taken another way. */
export async function cancelOnline(ctx: Ctx, id: string): Promise<Attempt['state']> {
  const attempt = await lockedAttempt(ctx, id)
  if (attempt.method !== 'online' || attempt.kind !== 'charge') throw wrong()
  if (attempt.state === 'waiting') await giveUp(ctx, attempt)
  return ((await attemptRow(ctx, id)) as AttemptRow).state as Attempt['state']
}

/**
 * Bills of this branch on which a card or a page may or may not have taken money, so that nobody takes it a
 * second time before somebody has looked.
 */
export async function billsInDoubt(ctx: Ctx): Promise<Set<string>> {
  const rows = await ctx.tx
    .selectFrom('payments.attempt')
    .select('checkId')
    .where('branchId', '=', ctx.branch)
    .where('state', '=', 'in_doubt')
    .where('checkId', 'is not', null)
    .execute()
  return new Set(rows.map((r) => r.checkId as string))
}
