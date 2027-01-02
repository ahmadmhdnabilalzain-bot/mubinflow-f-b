import type { Attempt } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { applyPayment, checkForPayment } from '../../ordering/index.ts'
import { cardTerminal } from '../infrastructure/terminal.ts'
import { type AttemptRow, attemptRow, finish, received } from './attempts.ts'
import { findPayment, lockCheckMoney } from './money.ts'
import { takable } from './pay.ts'
import { tillSettings } from './settings.ts'
import { myShift } from './shift.ts'

/** A card nobody reported back about for this long is a payment in doubt. */
export const CARD_SILENT_MINUTES = 5

export interface CardResult {
  id: string
  state: Attempt['state']
  openFils: number
  invoiceId: string | null
}

async function resultOf(ctx: Ctx, id: string): Promise<CardResult> {
  const attempt = (await attemptRow(ctx, id)) as AttemptRow
  const check = attempt.checkId ? await checkForPayment(ctx, attempt.checkId) : null
  return {
    id,
    state: attempt.state as Attempt['state'],
    openFils: check?.openFils ?? 0,
    invoiceId: check?.invoiceId ?? null,
  }
}

/** Holds a part of a bill before the card goes into the terminal, so that nobody else takes it meanwhile. */
export async function startCard(
  ctx: Ctx,
  checkId: string,
  input: { paymentId: string; amountFils: number; tipFils: number; tipFor?: string | null | undefined },
): Promise<CardResult> {
  await lockCheckMoney(ctx, checkId)
  // A practice bill never reaches the terminal, and nothing is written down about it here.
  const practised = await checkForPayment(ctx, checkId)
  if (practised?.practice) {
    const done = await applyPayment(ctx, checkId, { ...input, method: 'card' })
    return { id: input.paymentId, state: 'paid', openFils: done.openFils, invoiceId: null }
  }
  const before = await attemptRow(ctx, input.paymentId)
  if (before) {
    if (before.checkId !== checkId || before.amountFils !== input.amountFils) {
      throw conflict('payment_reused', 'This payment number was used for something else')
    }
    return resultOf(ctx, before.id)
  }
  const check = await takable(ctx, checkId, input.amountFils)
  const { terminal } = await tillSettings(ctx)
  const shift = await myShift(ctx)
  await ctx.tx
    .insertInto('payments.attempt')
    .values({
      id: input.paymentId,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      kind: 'charge',
      method: 'card',
      purpose: 'check',
      checkId,
      amountFils: input.amountFils,
      tipFils: input.tipFils,
      provider: terminal === 'connected' ? 'terminal' : 'manual',
      guestId: check.guestId,
      staffId: input.tipFor ?? check.waiterId ?? ctx.actor.id,
      takenBy: ctx.actor.id,
      takenByName: ctx.actor.name,
      shiftId: shift?.id ?? null,
      startedAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.live('payments', { id: input.paymentId })
  return resultOf(ctx, input.paymentId)
}

async function cardAttempt(ctx: Ctx, id: string): Promise<AttemptRow> {
  const seen = await attemptRow(ctx, id)
  if (!seen || seen.branchId !== ctx.branch || seen.method !== 'card' || !seen.checkId) {
    throw notFound('Payment')
  }
  await lockCheckMoney(ctx, seen.checkId)
  return (await attemptRow(ctx, id)) as AttemptRow
}

/** Writes down what the terminal said. A person decides about anything said twice differently. */
export async function cardResult(
  ctx: Ctx,
  id: string,
  result: 'approved' | 'declined' | 'unsure',
  slip?: string | null,
): Promise<CardResult> {
  const attempt = await cardAttempt(ctx, id)
  if (await findPayment(ctx, id)) return resultOf(ctx, id)
  if (result === 'approved') {
    // Also after "declined": the money is gone from the card all the same.
    if (slip) {
      await ctx.tx.updateTable('payments.attempt').set({ providerRef: slip }).where('id', '=', id).execute()
    }
    await received(ctx, { ...attempt, providerRef: slip ?? attempt.providerRef })
  } else if (attempt.state === 'waiting') {
    await finish(
      ctx,
      attempt,
      result === 'declined' ? 'failed' : 'in_doubt',
      result === 'unsure' ? 'no_answer' : undefined,
    )
  }
  return resultOf(ctx, id)
}

/** Sends the amount to a connected terminal and waits for what it says. */
export async function sendToTerminal(ctx: Ctx, id: string): Promise<CardResult> {
  const attempt = await cardAttempt(ctx, id)
  if (attempt.provider !== 'terminal') throw invalid('no_terminal', 'No card terminal is connected')
  if (attempt.state !== 'waiting') return resultOf(ctx, id)
  const answer = await cardTerminal(ctx.services).sale({
    attemptId: id,
    amountFils: attempt.amountFils + attempt.tipFils,
  })
  return cardResult(ctx, id, answer.result, answer.slip)
}

/** A card left waiting, as when the till was closed in the middle. The terminal is asked, if it can be. */
export async function checkSilentCards(ctx: Ctx): Promise<void> {
  const due = new Date(ctx.now.getTime() - CARD_SILENT_MINUTES * 60_000).toISOString()
  const silent = await ctx.tx
    .selectFrom('payments.attempt')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('method', '=', 'card')
    .where('kind', '=', 'charge')
    .where('state', '=', 'waiting')
    .where('startedAt', '<=', due)
    .execute()
  for (const attempt of silent) {
    const answer =
      attempt.provider === 'terminal' ? await cardTerminal(ctx.services).inquire(attempt.id) : null
    await cardResult(ctx, attempt.id, answer?.result ?? 'unsure', answer?.slip)
  }
}
