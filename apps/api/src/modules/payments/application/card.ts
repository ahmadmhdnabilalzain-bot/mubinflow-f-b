import type { Attempt, EventPayload } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { AppError, conflict, invalid, notFound } from '../../../platform/errors.ts'
import {
  askTerminalPayment,
  cancelTerminalPayment,
  hasOwnTerminal,
  receiptAfterPayment,
  startTerminalPayment,
  type TerminalPayment,
  terminalPayment,
} from '../../devices/index.ts'
import { applyPayment, checkForPayment, drillHere } from '../../ordering/index.ts'
import { cardSeen } from '../infrastructure/card.ts'
import { type AttemptRow, attemptRow, finish, noteCard, received } from './attempts.ts'
import { findPayment, lockCheckMoney, reservedFils } from './money.ts'
import { applyHeldDeposits, assertInvoiceable, requireTipPerson, takable } from './pay.ts'
import { give, sourcesWhere } from './refunds.ts'
import { reopen } from './reopen.ts'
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
    if ((await drillHere(ctx)) === 'no_card') {
      throw conflict('drill_no_card', 'The card machine is down in this drill. Take cash')
    }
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
  await applyHeldDeposits(ctx, checkId)
  const check = await takable(ctx, checkId, input.amountFils)
  await requireTipPerson(ctx, input.tipFor)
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
/**
 * A person books card money that no machine has confirmed and that they cannot show a code for. The payment says so
 * beside it for ever.
 */
export async function noteUnconfirmed(ctx: Ctx, id: string, reason: string): Promise<void> {
  await ctx.tx
    .updateTable('payments.attempt')
    .set({ handReason: reason, handByName: ctx.actor.name })
    .where('id', '=', id)
    .execute()
}

export async function cardResult(
  ctx: Ctx,
  id: string,
  result: 'approved' | 'declined' | 'unsure',
  slip?: string | null,
  /** The till that took the card, for its receipt printer. */
  tillId?: string | null,
  /** Said by the card machine itself, not typed by a person. */
  fromMachine = false,
): Promise<CardResult> {
  const attempt = await cardAttempt(ctx, id)
  if (await findPayment(ctx, id)) {
    // Booked on a person's word, and now the machine says the card was never charged.
    const contradicted = fromMachine && result === 'declined' && attempt.handReason !== null
    if (contradicted && !attempt.problem?.startsWith('machine_declined')) await notCharged(ctx, attempt)
    return resultOf(ctx, id)
  }
  if (result === 'approved') {
    // Also after "declined": the money is gone from the card all the same.
    if (slip) {
      await ctx.tx.updateTable('payments.attempt').set({ providerRef: slip }).where('id', '=', id).execute()
    }
    await received(ctx, { ...attempt, providerRef: slip ?? attempt.providerRef })
    const taken = await resultOf(ctx, id)
    // The card paid the last of the bill: its receipt comes out without anybody asking.
    if (attempt.purpose === 'check' && taken.invoiceId) {
      await receiptAfterPayment(ctx, { invoiceId: taken.invoiceId, tillId: tillId ?? null })
    }
    return taken
  } else if (
    fromMachine &&
    attempt.state === 'in_doubt' &&
    attempt.problem === 'no_answer' &&
    result === 'declined'
  ) {
    // The machine was asked and says nothing was charged: the doubt is over and the card can be tried again.
    await finish(ctx, attempt, 'failed')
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

/** What the cashier read off the terminal. Anything but "approved" also stops an amount still on its way there. */
export async function sayCardResult(
  ctx: Ctx,
  id: string,
  result: 'approved' | 'declined' | 'unsure',
  slip?: string | null,
): Promise<CardResult> {
  const attempt = await cardAttempt(ctx, id)
  const machine = attempt.provider === 'terminal' ? await terminalPayment(ctx, id) : null
  // A machine that has the sale says how it went, not a person. "Declined" or "not sure" asks it to stop.
  if (machine?.state === 'waiting') {
    if (result === 'approved') {
      throw conflict('machine_working', 'The card machine has this payment. Wait for its answer')
    }
    const stopped = await cancelTerminalPayment(ctx, id)
    // Gone before the machine had it: certainly nothing was charged.
    return stopped?.state === 'cancelled' ? cardResult(ctx, id, 'declined') : resultOf(ctx, id)
  }
  if (machine && result === 'approved' && attempt.state !== 'paid') {
    throw attempt.state === 'in_doubt'
      ? conflict('machine_doubt', 'The card machine did not answer. Decide it under payments in doubt')
      : conflict('machine_answered', 'The card machine answered this payment already')
  }
  // The amount never went to the machine that should have had it: taking a person's word for it instead needs somebody
  // who may settle doubtful payments.
  if (attempt.provider === 'terminal' && !machine && result === 'approved' && !(await findPayment(ctx, id))) {
    await ctx.allow('payments.resolve')
  }
  const written = await cardResult(ctx, id, result, slip)
  if (result !== 'approved') await cancelTerminalPayment(ctx, id)
  return written
}

/**
 * A payment a person confirmed, which the card machine now says never happened. The bill opens again, the money is
 * taken back out of the books, and a manager is told. A bill that may not be opened keeps it, and says so.
 */
async function notCharged(ctx: Ctx, attempt: AttemptRow): Promise<void> {
  const reason = 'The card machine says the card was not charged'
  const check = await checkForPayment(ctx, attempt.checkId as string)
  if (check?.status === 'paid' && check.invoiceId) {
    await sql`savepoint not_charged`.execute(ctx.tx)
    try {
      await reopen(ctx, check.invoiceId, reason)
      await sql`release savepoint not_charged`.execute(ctx.tx)
    } catch (error) {
      if (!(error instanceof AppError)) throw error
      await sql`rollback to savepoint not_charged`.execute(ctx.tx)
      return finish(ctx, attempt, 'in_doubt', 'machine_declined_closed')
    }
  }
  const sources = await sourcesWhere(ctx, { paymentId: attempt.id })
  const parts = sources.map((source) => ({
    source,
    amountFils: source.leftFils,
    tipFils: source.leftTipFils,
  }))
  await give(ctx, parts, { requestId: ctx.newId(), reason, creditNoteId: null, cardDone: true })
  await finish(ctx, attempt, 'in_doubt', 'machine_declined')
}

/** What the latest card on a bill's own machine came to, for a screen that waits. */
export async function machinePayment(
  ctx: Ctx,
  checkId: string,
): Promise<'waiting' | 'in_doubt' | 'failed' | null> {
  const last = await ctx.tx
    .selectFrom('payments.attempt')
    .select('state')
    .where('checkId', '=', checkId)
    .where('method', '=', 'card')
    .where('provider', '=', 'terminal')
    .where('kind', '=', 'charge')
    .orderBy('startedAt', 'desc')
    .orderBy('id', 'desc')
    .executeTakeFirst()
  return last && last.state !== 'paid' ? (last.state as 'waiting' | 'in_doubt' | 'failed') : null
}

/**
 * A guest presses "pay by card" on a kiosk with its own card machine: all that is open on the bill is sent there.
 * Pressed again while the machine works, nothing more happens.
 */
export async function chargeOwnMachine(ctx: Ctx, checkId: string, deviceId: string): Promise<void> {
  await lockCheckMoney(ctx, checkId)
  if (!(await hasOwnTerminal(ctx, deviceId))) throw invalid('no_terminal', 'No card terminal is connected')
  const before = await machinePayment(ctx, checkId)
  if (before === 'waiting') return
  // The card may have been charged: only a person can say, and nothing is sent again.
  if (before === 'in_doubt') throw conflict('ask_staff', 'Please ask our staff')
  const check = await checkForPayment(ctx, checkId)
  const amountFils = (check?.openFils ?? 0) - (await reservedFils(ctx, checkId))
  if (!check || amountFils <= 0) throw conflict('nothing_to_pay', 'There is nothing to pay')
  await takable(ctx, checkId, amountFils)
  const id = ctx.newId()
  await ctx.tx
    .insertInto('payments.attempt')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      kind: 'charge',
      method: 'card',
      purpose: 'check',
      checkId,
      amountFils,
      tipFils: 0,
      provider: 'terminal',
      guestId: check.guestId,
      staffId: check.waiterId,
      startedAt: ctx.now.toISOString(),
    })
    .execute()
  await startTerminalPayment(ctx, { attemptId: id, amountFils, tillId: deviceId })
  await ctx.live('payments', { id })
}

/** What a terminal's word means for the payment. Cancelled on the terminal: nothing was charged. */
const meaning = (state: Exclude<TerminalPayment['state'], 'waiting'>) =>
  state === 'approved' ? 'approved' : state === 'unsure' ? 'unsure' : 'declined'

/** Sends the amount to the terminal of this till. What it says comes later, as devices.terminal_answered. */
export async function sendToTerminal(ctx: Ctx, id: string): Promise<CardResult> {
  const attempt = await cardAttempt(ctx, id)
  if (attempt.provider !== 'terminal') throw invalid('no_terminal', 'No card terminal is connected')
  // Never sent a second time after a lost answer: the machine is asked what it did.
  if (attempt.state === 'in_doubt') {
    const said = await askTerminalPayment(ctx, id)
    if (said && said.state !== 'waiting' && said.state !== 'unsure') {
      return cardResult(ctx, id, meaning(said.state), said.slip, null, true)
    }
    return resultOf(ctx, id)
  }
  if (attempt.state !== 'waiting') return resultOf(ctx, id)
  // The bill may have grown since the card was started.
  const check = await checkForPayment(ctx, attempt.checkId as string)
  if (check) assertInvoiceable(check)
  const sent = await startTerminalPayment(ctx, {
    attemptId: id,
    amountFils: attempt.amountFils + attempt.tipFils,
  })
  if (!sent) throw invalid('no_terminal', 'No card terminal is connected')
  if (sent.state === 'waiting') return resultOf(ctx, id)
  return cardResult(ctx, id, meaning(sent.state), sent.slip)
}

/** The terminal has spoken, perhaps long after it was asked. Safe to hear twice. */
export async function terminalAnswered(
  ctx: Ctx,
  answer: EventPayload<'devices.terminal_answered'>,
): Promise<void> {
  const attempt = await attemptRow(ctx, answer.attemptId)
  if (!attempt?.checkId || attempt.method !== 'card') return
  // Noted before the money is booked, so that fees can be checked by card.
  await noteCard(ctx, attempt, cardSeen(answer.card?.brand, answer.card?.country))
  await cardResult(ctx, attempt.id, meaning(answer.result), answer.slip, answer.tillId, true)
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
    const said = attempt.provider === 'terminal' ? await askTerminalPayment(ctx, attempt.id) : null
    // Still on its way: the devices module gives up on it by itself and says so.
    if (said?.state === 'waiting') continue
    await cardResult(ctx, attempt.id, said ? meaning(said.state) : 'unsure', said?.slip)
  }
}
