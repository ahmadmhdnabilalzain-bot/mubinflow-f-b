import type { PaymentMethod, RefundPreview, RefundResult, RefundView } from '@mubinflow/contracts'
import { localDate, roundToCoin } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { openDrawer } from '../../devices/index.ts'
import {
  balance,
  cancelValue,
  expiryDay,
  giveBack,
  issue,
  reopenValue,
  returnable,
} from '../../guests/index.ts'
import { noteReturned } from '../../ordering/index.ts'
import { getInvoice, issueCreditNote, receiptDocument } from '../../tax/index.ts'
import { GatewayRefused, GatewayUnreachable } from '../infrastructure/gateway.ts'
import { companyNamed } from '../infrastructure/registry.ts'
import { accountOf, gatewayFor } from './account.ts'
import { type AttemptRow, finish } from './attempts.ts'
import { matchDepositInvoice } from './deposit-invoices.ts'
import { lockDeposit, openDeposits } from './deposits.ts'
import { creditFollower } from './followers.ts'
import { refundToHand } from './hand-over.ts'
import { allowAmount } from './limits.ts'
import { lockCheckMoney, today } from './money.ts'
import { owedOnCheck } from './owed.ts'
import { checkOfInvoice } from './receipts.ts'
import { tillSettings } from './settings.ts'
import { myShift, requireShift } from './shift.ts'

/** A payment with what of it can still go back. */
interface Source {
  id: string
  method: string
  purpose: string
  amountFils: number
  tipFils: number
  leftFils: number
  leftTipFils: number
  referenceId: string
  guestId: string | null
  staffId: string | null
  provider: string | null
  providerRef: string | null
  valueAccountId: string | null
}

export async function sourcesWhere(
  ctx: Ctx,
  where: { checkId: string } | { paymentId: string } | { paymentIds: string[] } | { storedFor: string },
  /** Who is handing over: what is set aside for this one is theirs to take. */
  owedId: string | null = null,
) {
  const { rows } = await sql<Source>`
    select p.id, p.method, p.purpose, p.amount_fils, p.tip_fils, p.reference_id, p.guest_id, p.staff_id,
      p.provider, p.provider_ref, p.value_account_id,
      greatest(p.amount_fils - coalesce(r.amount, 0) - coalesce(a.amount, 0) - coalesce(c.amount, 0)
        - coalesce(o.amount, 0), 0)::int as left_fils,
      (p.tip_fils - coalesce(r.tip, 0) - coalesce(a.tip, 0))::int as left_tip_fils
    from payments.payment p
    left join lateral (
      select sum(amount_fils) as amount, sum(tip_fils) as tip from payments.refund where payment_id = p.id
    ) r on true
    -- Money that may already be on its way back.
    left join lateral (
      select sum(amount_fils) as amount, sum(tip_fils) as tip from payments.attempt
      where kind = 'refund' and reference = p.id::text and state = 'in_doubt'
    ) a on true
    -- Money a card company has taken back, or is about to, is not given back a second time.
    left join lateral (
      select sum(amount_fils) as amount from payments.chargeback
      where payment_id = p.id and state <> 'won'
    ) c on true
    -- Money a back office credit note says goes back, still to be handed over.
    left join lateral (
      select sum(greatest((part->>'fils')::int
        - coalesce((select sum(amount_fils) from payments.refund
            where request_id = owed.id and payment_id = p.id), 0)
        - coalesce((select sum(amount_fils) from payments.attempt
            where kind = 'refund' and reference_id = owed.id and reference = p.id::text and state = 'in_doubt'), 0),
        0)) as amount
      from payments.owed_refund owed, jsonb_array_elements(owed.parts) part
      where owed.branch_id = p.branch_id and part->>'paymentId' = p.id::text
        and owed.id is distinct from ${owedId}::uuid
    ) o on true
    where p.branch_id = ${ctx.branch}
      and ${
        'checkId' in where
          ? sql`p.check_id = ${where.checkId}`
          : 'paymentId' in where
            ? sql`p.id = ${where.paymentId}`
            : 'paymentIds' in where
              ? sql`p.id = any(${where.paymentIds}::uuid[])`
              : sql`p.purpose = 'store_credit' and p.reference_id = ${where.storedFor}`
      }
    order by p.taken_at desc, p.id desc
  `.execute(ctx.tx)
  return rows
}

type CardReopened = NonNullable<RefundResult['cardReopened']>

interface Part {
  source: Source
  amountFils: number
  tipFils: number
}

/** Which payments the money goes back to: the last one first. */
export function plan(sources: Source[], totalFils: number, tips: boolean): Part[] {
  let left = totalFils
  const parts: Part[] = []
  for (const source of sources) {
    const amountFils = Math.max(0, Math.min(left, source.leftFils))
    const tipFils = tips ? Math.max(0, source.leftTipFils) : 0
    left -= amountFils
    if (amountFils || tipFils) parts.push({ source, amountFils, tipFils })
  }
  return parts
}

/** What a follower is told of a credit note and where its money goes. */
export const credited = (
  note: { totals: { totalFils: number; vatFils: number } },
  parts: readonly Part[],
) => ({
  onAccountFils: parts
    .filter((p) => p.source.method === 'house_account')
    .reduce((s, p) => s + p.amountFils, 0),
  totalFils: note.totals.totalFils,
  vatFils: note.totals.vatFils,
})

export async function refundView(ctx: Ctx, invoiceId: string): Promise<RefundView> {
  const detail = await getInvoice(ctx, invoiceId)
  const checkId = await checkOfInvoice(ctx, invoiceId)
  const sources = await sourcesWhere(ctx, { checkId })
  return {
    invoice: await receiptDocument(ctx, invoiceId),
    checkId,
    left: detail.left,
    // What is set aside has not left yet.
    givenBackFils:
      sources.reduce((s, p) => s + p.amountFils - p.leftFils, 0) - (await owedOnCheck(ctx, checkId)),
    owedFils: await owedOnCheck(ctx, checkId),
    handOver: await refundToHand(ctx, checkId),
  }
}

export type Lines = { lineId: string; qty?: number | null | undefined }[] | null | undefined

/** Issues the credit note and works out the money. Nothing left of the sale: all that was paid goes back. */
export async function credit(
  ctx: Ctx,
  invoiceId: string,
  lines: Lines,
  reason: string,
  tips: boolean,
  /** What was put on account comes off before anything is handed back, so that a debt is what shrinks. */
  accountFirst = false,
) {
  const checkId = await checkOfInvoice(ctx, invoiceId)
  const note = await issueCreditNote(ctx, { invoiceId, reason, lines })
  const { left } = await getInvoice(ctx, invoiceId)
  const sources = await sourcesWhere(ctx, { checkId })
  const nothingLeft = Object.values(left).every((qty) => qty <= 0)
  const paid = sources.reduce((s, p) => s + Math.max(0, p.leftFils), 0)
  const total = nothingLeft ? paid : Math.min(paid, note.totals.totalFils)
  return { checkId, note, parts: plan(accountFirst ? onAccountFirst(sources) : sources, total, tips) }
}

export const onAccountFirst = <T extends { method: string }>(sources: T[]) =>
  [...sources].sort((a, b) => Number(b.method === 'house_account') - Number(a.method === 'house_account'))

export async function refundPreview(
  ctx: Ctx,
  invoiceId: string,
  lines: Lines,
  tips: boolean,
): Promise<RefundPreview> {
  await lockCheckMoney(ctx, await checkOfInvoice(ctx, invoiceId))
  // The credit note is the one place that knows the sum, so it is made and thrown away.
  await sql`savepoint preview`.execute(ctx.tx)
  const follow = await creditFollower(ctx, (await getInvoice(ctx, invoiceId)).invoice.orderId)
  const { parts } = await credit(ctx, invoiceId, lines, 'Preview', tips, follow !== null)
  await sql`rollback to savepoint preview`.execute(ctx.tx)
  return {
    totalFils: parts.reduce((s, p) => s + p.amountFils + p.tipFils, 0),
    parts: parts.map((p) => ({
      paymentId: p.source.id,
      method: p.source.method as PaymentMethod,
      amountFils: p.amountFils,
      tipFils: p.tipFils,
    })),
  }
}

interface Request {
  requestId: string
  reason: string
  creditNoteId: string | null
  /** The cashier gave the money back on the stand-alone terminal. */
  cardDone: boolean
}

export async function writeRefund(
  ctx: Ctx,
  part: Part,
  request: Request,
  about: { shiftId: string | null; providerRef?: string | null; roundingFils?: number },
) {
  const { source, amountFils, tipFils } = part
  const id = ctx.newId()
  const day = await today(ctx)
  await ctx.tx
    .insertInto('payments.refund')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      requestId: request.requestId,
      paymentId: source.id,
      purpose: source.purpose,
      referenceId: source.referenceId,
      method: source.method,
      amountFils,
      tipFils,
      reason: request.reason,
      creditNoteId: request.creditNoteId,
      providerRef: about.providerRef ?? null,
      shiftId: about.shiftId,
      roundingFils: about.roundingFils ?? 0,
      staffId: source.staffId,
      staffName: ctx.actor.name,
      approvedBy: ctx.approvedBy,
      businessDay: day,
      at: ctx.now.toISOString(),
    })
    .execute()
  // A re-opened bill counts it off what was paid.
  if (!request.creditNoteId) {
    await noteReturned(ctx, { paymentId: source.id, refundId: id, amountFils })
  }
  await ctx.emit('payments.refunded', {
    refundId: id,
    reason: request.reason,
    paymentId: source.id,
    purpose: source.purpose as 'check',
    referenceId: source.referenceId,
    method: source.method as PaymentMethod,
    amountFils,
    tipFils,
    guestId: source.guestId,
    staffId: source.staffId,
    shiftId: about.shiftId,
    businessDay: day,
    ...(about.roundingFils ? { roundingFils: about.roundingFils } : {}),
  })
  // An advance invoice follows the deposit the money left, or came back to.
  const deposit =
    source.purpose === 'deposit' ? source.id : source.method === 'deposit' ? source.valueAccountId : null
  if (deposit) await matchDepositInvoice(ctx, deposit)
  await ctx.audit('payments.refunded', {
    entity: 'payment',
    entityId: source.id,
    details: { method: source.method, amountFils, tipFils, reason: request.reason },
  })
  await ctx.live('payments', { id: source.id })
}

/** Puts gift card or credit money back: on the same card when all of it goes back, else on a new one. */
async function toValue(
  ctx: Ctx,
  part: Part,
  reason: string,
): Promise<{ code: string | null; reopened: CardReopened | null }> {
  const { source, amountFils, tipFils } = part
  // A deposit names itself there, not a card: what is left of it is counted from its payments and refunds.
  if (!source.valueAccountId || source.method === 'deposit') return { code: null, reopened: null }
  const card = await returnable(ctx, source.valueAccountId)
  // Money put back on a card that has run out is good for the venue's own time from today.
  const until = card.expired
    ? expiryDay(localDate(ctx.now), (await tillSettings(ctx)).refundedCardMonths)
    : null
  const whole = amountFils + tipFils
  if (whole === source.amountFils + source.tipFils) {
    if (until) await reopenValue(ctx, source.valueAccountId, until)
    await giveBack(ctx, { accountId: source.valueAccountId, sourceId: source.id })
    return { code: null, reopened: until ? { codeEnd: card.codeEnd, until } : null }
  }
  const account = await balance(ctx, { accountId: source.valueAccountId })
  const { code } = await issue(
    ctx,
    {
      // Part of what a pass paid cannot go back as uses: it goes back as money on a card.
      kind: source.method === 'pass' ? 'gift_card' : (source.method as 'gift_card' | 'store_credit'),
      amount: whole,
      paidFils: whole,
      guestId: account.guestId,
      reason,
      ...(until ? { expiresOn: until } : {}),
    },
    { origin: 'refund' },
  )
  return { code, reopened: until ? { codeEnd: code.slice(-4), until } : null }
}

export const stableId = async (ctx: Ctx, ...parts: string[]) =>
  (await sql<{ id: string }>`select platform.stable_id(${sql.join(parts)}) as id`.execute(ctx.tx)).rows[0]
    ?.id as string

/** Asks the payment company to send money back. Null: it did not answer, or said no. */
export async function viaGateway(ctx: Ctx, source: Source, refundId: string, amountFils: number) {
  const account = source.provider ? await accountOf(ctx, source.provider) : null
  if (!account || !source.providerRef) {
    throw invalid('online_payments_off', 'Online payment is not set up')
  }
  const gateway = await gatewayFor(ctx, account)
  try {
    const answer = await gateway.refund({ ref: source.providerRef, refundId, amountFils })
    return answer.state === 'done' ? { ref: answer.ref } : { problem: 'refund_refused' }
  } catch (error) {
    if (error instanceof GatewayUnreachable) return { problem: 'gateway_unreachable' }
    if (error instanceof GatewayRefused) return { problem: 'refund_refused' }
    throw error
  }
}

/** A refund the payment company did not confirm: a person looks, and asks again or ticks it off. */
export async function holdRefund(ctx: Ctx, part: Part, request: Request, refundId: string, problem: string) {
  const { source, amountFils, tipFils } = part
  await ctx.tx
    .insertInto('payments.attempt')
    .values({
      id: refundId,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      kind: 'refund',
      method: 'online',
      purpose: source.purpose as 'check',
      checkId: null,
      referenceId: request.requestId,
      reference: source.id,
      creditNoteId: request.creditNoteId,
      reason: request.reason,
      amountFils,
      tipFils,
      provider: source.provider as string,
      providerRef: source.providerRef,
      takenBy: ctx.actor.id,
      takenByName: ctx.actor.name,
      startedAt: ctx.now.toISOString(),
    })
    .onConflict((c) => c.column('id').doNothing())
    .execute()
  const attempt = await ctx.tx
    .selectFrom('payments.attempt')
    .selectAll()
    .where('id', '=', refundId)
    .executeTakeFirstOrThrow()
  await finish(ctx, attempt, 'in_doubt', problem)
}

/**
 * Gives the parts back, each the way it came. The payment company is asked last: once it has sent money, nothing
 * after it may undo what is written down.
 */
export async function give(ctx: Ctx, parts: Part[], request: Request) {
  let cashFils = 0
  let code: string | null = null
  let cardReopened: CardReopened | null = null
  let inDoubt = false
  const online = parts.filter((p) => p.source.method === 'online')
  // There are no coins for odd fils. All the cash of one refund is rounded together, on its last part.
  const inCash = parts.filter((p) => p.source.method === 'cash')
  const { coinFils } = await tillSettings(ctx)
  const { rounding } = roundToCoin(
    inCash.reduce((s, p) => s + p.amountFils + p.tipFils, 0),
    coinFils,
  )
  for (const part of parts) {
    const { source, amountFils, tipFils } = part
    if (source.method === 'online') continue
    // The shift of whoever hands it back, as for money taken: its report must agree with the card machine.
    let shiftId: string | null = null
    const roundingFils = part === inCash.at(-1) ? rounding : 0
    if (source.method === 'cash') {
      shiftId = (await requireShift(ctx)).id
      cashFils += amountFils + tipFils + roundingFils
    } else {
      if (source.method === 'card' && !request.cardDone) {
        throw conflict('give_back_on_terminal', 'Give the money back on the card terminal first', {
          amountFils: amountFils + tipFils,
        })
      }
      shiftId = (await myShift(ctx))?.id ?? null
    }
    const value = await toValue(ctx, part, request.reason)
    code = value.code ?? code
    cardReopened = value.reopened ?? cardReopened
    await writeRefund(ctx, part, request, { shiftId, roundingFils })
  }
  let sent = 0
  for (const part of online) {
    const refundId = await stableId(ctx, request.requestId, part.source.id)
    const answer = await viaGateway(ctx, part.source, refundId, part.amountFils + part.tipFils)
    if (answer.ref !== undefined) {
      sent++
      await writeRefund(ctx, part, request, { shiftId: null, providerRef: answer.ref })
    } else if (answer.problem === 'refund_refused' && sent === 0 && !inDoubt) {
      // Nothing has left or may have left, so the whole refund can simply be called off.
      throw conflict('refund_refused', 'The payment company refused the refund')
    } else {
      inDoubt = true
      await holdRefund(ctx, part, request, refundId, answer.problem)
    }
  }
  if (cashFils > 0) await openDrawer(ctx, { reason: 'refund', key: request.requestId })
  return { cashFils, roundingFils: rounding, code, inDoubt, cardReopened }
}

export async function done(ctx: Ctx, requestId: string): Promise<RefundResult | null> {
  const rows = await ctx.tx
    .selectFrom('payments.refund')
    .select(['amountFils', 'tipFils', 'roundingFils', 'method', 'creditNoteId'])
    .where('requestId', '=', requestId)
    .execute()
  const held = await ctx.tx
    .selectFrom('payments.attempt')
    .select(['amountFils', 'tipFils', 'creditNoteId'])
    .where('kind', '=', 'refund')
    .where('referenceId', '=', requestId)
    .where('state', '=', 'in_doubt')
    .execute()
  const handed = rows.map((r) => ({ ...r, amountFils: r.amountFils + r.roundingFils }))
  const all = [...handed, ...held]
  if (all.length === 0) return null
  const sum = (list: { amountFils: number; tipFils: number }[]) =>
    list.reduce((s, r) => s + r.amountFils + r.tipFils, 0)
  return {
    creditNoteId: all[0]?.creditNoteId ?? null,
    totalFils: sum(all),
    cashFils: sum(handed.filter((r) => r.method === 'cash')),
    code: null,
    inDoubt: held.length > 0,
    cardReopened: null,
  }
}

export async function refund(
  ctx: Ctx,
  invoiceId: string,
  input: {
    refundId: string
    lines?: Lines
    reason: string
    tips: boolean
    cardDone: boolean
  },
): Promise<RefundResult> {
  const checkId = await checkOfInvoice(ctx, invoiceId)
  await lockCheckMoney(ctx, checkId)
  const before = await done(ctx, input.refundId)
  if (before) return before
  const follow = await creditFollower(ctx, (await getInvoice(ctx, invoiceId)).invoice.orderId)
  const { note, parts } = await credit(ctx, invoiceId, input.lines, input.reason, input.tips, follow !== null)
  await follow?.(credited(note, parts))
  // Counted over the whole bill, so that a large refund cannot be cut into small ones.
  const already = (await sourcesWhere(ctx, { checkId })).reduce(
    (s, p) => s + p.amountFils + p.tipFils - p.leftFils - p.leftTipFils,
    0,
  )
  const now = parts.reduce((s, p) => s + p.amountFils + p.tipFils, 0)
  await allowAmount(ctx, already + now, (await tillSettings(ctx)).refundLimitFils, 'payments.refund_large')
  const result = await give(ctx, parts, {
    requestId: input.refundId,
    reason: input.reason,
    creditNoteId: note.id,
    cardDone: input.cardDone,
  })
  const { roundingFils, ...given } = result
  return {
    creditNoteId: note.id,
    totalFils: parts.reduce((s, p) => s + p.amountFils + p.tipFils, roundingFils),
    ...given,
  }
}

export async function refundDeposit(
  ctx: Ctx,
  depositId: string,
  input: { refundId: string; reason: string; cardDone: boolean },
): Promise<void> {
  // The same lock a chargeback takes, so the same money is not returned twice.
  await lockCheckMoney(ctx, depositId)
  await lockDeposit(ctx, depositId)
  if (await done(ctx, input.refundId)) return
  const [deposit] = await openDeposits(ctx, depositId)
  const [source] = await sourcesWhere(ctx, { paymentId: depositId })
  if (!deposit || !source || source.purpose !== 'deposit') throw notFound('Deposit')
  const amountFils = Math.min(deposit.leftFils, source.leftFils)
  if (amountFils <= 0) throw conflict('nothing_left', 'Nothing is left to give back')
  await allowAmount(ctx, amountFils, (await tillSettings(ctx)).refundLimitFils, 'payments.refund_large')
  await give(ctx, [{ source, amountFils, tipFils: 0 }], {
    requestId: input.refundId,
    reason: input.reason,
    creditNoteId: null,
    cardDone: input.cardDone,
  })
}

/**
 * Gives part of a deposit back without anybody standing at the till: only money paid online can go that way. False
 * when it has to be handed back by a person.
 */
export async function returnOnlineDeposit(
  ctx: Ctx,
  depositId: string,
  amountFils: number,
  request: { requestId: string; reason: string },
): Promise<boolean> {
  await lockDeposit(ctx, depositId)
  if (await done(ctx, request.requestId)) return true
  const [source] = await sourcesWhere(ctx, { paymentId: depositId })
  if (source?.method !== 'online') return false
  await give(ctx, [{ source, amountFils, tipFils: 0 }], { ...request, creditNoteId: null, cardDone: false })
  return true
}

/** A gift card or credit sale undone: what is still on it comes off, and that money goes back the way it came. */
export async function refundValue(
  ctx: Ctx,
  paymentId: string,
  input: { refundId: string; reason: string; cardDone: boolean },
): Promise<void> {
  await lockCheckMoney(ctx, paymentId)
  await ctx.lock(`payments.value_sale:${paymentId}`)
  if (await done(ctx, input.refundId)) return
  const [source] = await sourcesWhere(ctx, { paymentId })
  if (!source || (source.purpose !== 'gift_card' && source.purpose !== 'store_credit')) {
    throw notFound('Payment')
  }
  const { valueFils } = await cancelValue(ctx, { accountId: source.referenceId, sourceId: input.refundId })
  const amountFils = Math.min(valueFils, source.leftFils)
  if (amountFils <= 0) throw conflict('nothing_left', 'Nothing is left to give back')
  await give(ctx, [{ source, amountFils, tipFils: 0 }], {
    requestId: input.refundId,
    reason: input.reason,
    creditNoteId: null,
    cardDone: input.cardDone,
  })
}

/** Money that arrived and is on no bill goes back to where it came from. */
export async function giveBackReceived(ctx: Ctx, attempt: AttemptRow): Promise<void> {
  const [source] = await sourcesWhere(ctx, { paymentId: attempt.id })
  if (!source) throw notFound('Payment')
  const part = { source, amountFils: source.leftFils, tipFils: source.leftTipFils }
  const result = await give(ctx, [part], {
    requestId: attempt.id,
    reason: 'Money that was on no bill',
    creditNoteId: null,
    // The person deciding was told to give it back first.
    cardDone: true,
  })
  // A refund the company did not confirm is now its own payment in doubt.
  await finish(ctx, attempt, 'failed', result.inDoubt ? 'giving_back' : 'given_back')
}

/** Asks the payment company again, or writes down that the money is known to have gone back. */
export async function retryRefund(ctx: Ctx, attempt: AttemptRow, confirmed: boolean): Promise<void> {
  const [source] = await sourcesWhere(ctx, { paymentId: attempt.reference as string })
  if (!source) throw notFound('Payment')
  const part = { source, amountFils: attempt.amountFils, tipFils: attempt.tipFils }
  let providerRef: string | null = null
  if (!confirmed) {
    // Nobody knows whether it went, and this company may pay twice when asked twice: a person looks in its dashboard.
    if (attempt.problem !== 'refund_refused' && !companyNamed(source.provider ?? '')?.can.repeatableRefunds) {
      throw conflict(
        'refund_not_repeatable',
        'Look in your account with the payment company whether the money went back, then record it',
      )
    }
    // The same refund number: a company that did send it the first time does not send it twice.
    const answer = await viaGateway(ctx, source, attempt.id, part.amountFils + part.tipFils)
    if (answer.ref === undefined) {
      await finish(ctx, attempt, 'in_doubt', answer.problem)
      return
    }
    providerRef = answer.ref
  }
  await writeRefund(
    ctx,
    part,
    {
      requestId: attempt.referenceId as string,
      reason: attempt.reason ?? '',
      creditNoteId: attempt.creditNoteId,
      cardDone: true,
    },
    { shiftId: null, providerRef },
  )
  await finish(ctx, attempt, 'paid')
}

/**
 * Gives back money that another module keeps as a balance, such as the unused part of a prepaid meal plan. It goes
 * the way it came, newest top-up first. That module checks the balance and decides who may do this. A refund id that
 * was already done answers the same and gives nothing.
 */
export async function returnStoredMoney(
  ctx: Ctx,
  input: { refundId: string; referenceId: string; amountFils: number; reason: string; cardDone: boolean },
): Promise<RefundResult> {
  await lockCheckMoney(ctx, input.referenceId)
  const before = await done(ctx, input.refundId)
  if (before) return before
  const parts = plan(await sourcesWhere(ctx, { storedFor: input.referenceId }), input.amountFils, false)
  const total = parts.reduce((s, p) => s + p.amountFils, 0)
  if (total !== input.amountFils) {
    throw conflict('not_that_much_here', 'This branch did not take that much for this account')
  }
  const given = await give(ctx, parts, {
    requestId: input.refundId,
    reason: input.reason,
    creditNoteId: null,
    cardDone: input.cardDone,
  })
  return { creditNoteId: null, totalFils: total, ...given }
}
