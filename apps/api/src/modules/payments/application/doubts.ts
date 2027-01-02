import type { Attempt } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { askTerminalPayment, terminalPayment } from '../../devices/index.ts'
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
    // Money a card machine says never existed is not money that arrived.
    received:
      row.kind === 'charge' &&
      !row.problem?.startsWith('machine_declined') &&
      !!(await findPayment(ctx, row.id)),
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
  reason?: string,
): Promise<Attempt['state']> {
  const attempt = await lockedAttempt(ctx, id)
  if (attempt.state !== 'in_doubt') throw conflict('already_decided', 'This was already decided')
  await ctx.audit('payments.doubt_decided', {
    entity: 'payment',
    entityId: id,
    details: { decision, amountFils: attempt.amountFils, tipFils: attempt.tipFils, reason: reason ?? null },
  })

  if (attempt.problem?.startsWith('machine_declined')) {
    // The manager has seen it: there is nothing left to decide.
    if (decision !== 'not_taken') throw wrong()
    await finish(ctx, attempt, 'failed')
  } else if (attempt.kind === 'refund') {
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
    await takenByHand(ctx, attempt, reason)
  } else {
    throw wrong()
  }
  return ((await attemptRow(ctx, id)) as AttemptRow).state as Attempt['state']
}

/**
 * A person says the card was charged. Where the card machine had the sale and never answered, they say why, the
 * payment is marked as unconfirmed, and the machine is asked once more.
 */
async function takenByHand(ctx: Ctx, attempt: AttemptRow, reason: string | undefined): Promise<void> {
  const machine = attempt.provider === 'terminal' ? await terminalPayment(ctx, attempt.id) : null
  if (!machine) return received(ctx, attempt)
  if (machine.state === 'waiting') {
    throw conflict('machine_working', 'The card machine has this payment. Wait for its answer')
  }
  if (machine.state === 'declined' || machine.state === 'cancelled') {
    throw conflict('machine_answered', 'The card machine answered this payment already')
  }
  if (!reason) throw invalid('reason_needed', 'Say why you know the card was charged')
  const marked = { handReason: reason, handByName: ctx.actor.name }
  await ctx.tx.updateTable('payments.attempt').set(marked).where('id', '=', attempt.id).execute()
  await received(ctx, { ...attempt, ...marked })
  await askTerminalPayment(ctx, attempt.id)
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
export async function billsInDoubt(ctx: Ctx): Promise<Map<string, { amountFils: number; at: string }[]>> {
  const rows = await ctx.tx
    .selectFrom('payments.attempt')
    .select(['checkId', 'amountFils', 'tipFils', 'startedAt'])
    .where('branchId', '=', ctx.branch)
    .where('state', '=', 'in_doubt')
    .where('checkId', 'is not', null)
    .orderBy('startedAt')
    .execute()
  const bills = new Map<string, { amountFils: number; at: string }[]>()
  for (const row of rows) {
    const id = row.checkId as string
    // What the machine was asked for, the tip with it.
    const attempt = { amountFils: row.amountFils + row.tipFils, at: row.startedAt }
    bills.set(id, [...(bills.get(id) ?? []), attempt])
  }
  return bills
}
