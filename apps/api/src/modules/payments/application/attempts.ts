import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { AppError } from '../../../platform/errors.ts'
import { receiptAfterPayment } from '../../devices/index.ts'
import { partNotPaid } from '../../ordering/index.ts'
import type { CardSeen } from '../infrastructure/card.ts'
import { makeGiftCard } from './gift-online.ts'
import { bookMoney, type Money, type Purpose, payCheck } from './money.ts'
import { makePlanPass } from './plan-pass.ts'
import { treatDetail } from './treat-detail.ts'

/** Starts the reference of a payment made from the code of a bill: its receipt is printed at the till. */
export const QR_REFERENCE = 'qr:'

/** A payment somebody is making: a card at the terminal, a page a guest has open, money not yet given back. */
export const attemptRow = (ctx: Ctx, id: string) =>
  ctx.tx.selectFrom('payments.attempt').selectAll().where('id', '=', id).executeTakeFirst()

export type AttemptRow = NonNullable<Awaited<ReturnType<typeof attemptRow>>>

export async function finish(
  ctx: Ctx,
  attempt: AttemptRow,
  state: 'paid' | 'failed' | 'in_doubt',
  problem?: string,
) {
  await ctx.tx
    .updateTable('payments.attempt')
    .set({
      state,
      problem: problem ?? null,
      checkedAt: ctx.now.toISOString(),
      finishedAt: state === 'in_doubt' ? null : ctx.now.toISOString(),
    })
    .where('id', '=', attempt.id)
    .execute()
  if (state === 'in_doubt') {
    await ctx.notify({
      kind: 'payments.in_doubt',
      severity: 'warning',
      permission: 'payments.resolve',
      params: { amountFils: attempt.amountFils + attempt.tipFils },
      link: '/pos/doubts',
      dedupeKey: `payments.doubt:${attempt.id}`,
    })
  }
  await ctx.audit(`payments.${attempt.method}_${state}`, {
    entity: 'payment',
    entityId: attempt.id,
    details: { amountFils: attempt.amountFils, tipFils: attempt.tipFils, problem: problem ?? null },
  })
  await ctx.live('payments', { id: attempt.id })
  if (state === 'failed' && attempt.checkId) await partNotPaid(ctx, attempt.checkId)
}

export const moneyOf = (attempt: AttemptRow): Money => ({
  paymentId: attempt.id,
  ...(attempt.cardScheme || attempt.cardArea
    ? { card: { scheme: attempt.cardScheme, area: attempt.cardArea } as CardSeen }
    : {}),
  purpose: attempt.purpose as Purpose,
  method: attempt.method as 'card' | 'online',
  amountFils: attempt.amountFils,
  tipFils: attempt.tipFils,
  checkId: attempt.checkId,
  referenceId: attempt.referenceId,
  guestId: attempt.guestId,
  staffId: attempt.staffId,
  shiftId: attempt.shiftId,
  provider: attempt.provider,
  providerRef: attempt.providerRef,
  ...(attempt.linkId ? { linkId: attempt.linkId } : {}),
  // Shown beside the payment for ever: the card machine did not confirm it.
  ...(attempt.handReason ? { detail: `unconfirmed: ${attempt.handReason}` } : {}),
})

/** Writes down which card it was, before the money is booked with it. */
export async function noteCard(
  ctx: Ctx,
  attempt: AttemptRow,
  card: CardSeen | undefined,
): Promise<AttemptRow> {
  if (!card) return attempt
  const values = { cardScheme: card.scheme, cardArea: card.area }
  await ctx.tx.updateTable('payments.attempt').set(values).where('id', '=', attempt.id).execute()
  return { ...attempt, ...values }
}

/** Books what the gateway or the terminal confirmed. The money is real, even when the bill no longer wants it. */
export async function received(ctx: Ctx, attempt: AttemptRow): Promise<void> {
  const money = moneyOf(attempt)
  // The money is for the card that it buys, which is made now.
  // A plan month paid from the guest's page arrives the same way, and becomes that month's pass.
  if (money.purpose === 'gift_card') {
    money.referenceId = (await makePlanPass(ctx, attempt)) ?? (await makeGiftCard(ctx, attempt))
  }
  // The till shows which treat a deposit is.
  if (money.purpose === 'deposit' && money.referenceId) {
    money.detail ??= await treatDetail(ctx, money.referenceId)
  }
  if (money.purpose !== 'check' || !money.checkId) {
    await bookMoney(ctx, money)
    return finish(ctx, attempt, 'paid')
  }
  await sql`savepoint pay`.execute(ctx.tx)
  try {
    const { invoiceId } = await payCheck(ctx, { ...money, checkId: money.checkId })
    await sql`release savepoint pay`.execute(ctx.tx)
    await ctx.tx.updateTable('payments.attempt').set({ invoiceId }).where('id', '=', attempt.id).execute()
    // The guest paid from the code on their bill: the till prints the receipt as if it had taken the money.
    if (invoiceId && attempt.method === 'online' && attempt.reference?.startsWith(QR_REFERENCE)) {
      await receiptAfterPayment(ctx, { invoiceId })
    }
    return finish(ctx, attempt, 'paid')
  } catch (error) {
    if (!(error instanceof AppError)) throw error
    await sql`rollback to savepoint pay`.execute(ctx.tx)
    // Paid meanwhile, split again or made smaller. The money is written down and a person decides.
    await bookMoney(ctx, money)
    return finish(ctx, attempt, 'in_doubt', error.code)
  }
}
