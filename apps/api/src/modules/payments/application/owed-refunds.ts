import type { OwedRefund, PaymentMethod, RefundResult } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { getInvoice, issueCreditNote } from '../../tax/index.ts'
import { creditFollower } from './followers.ts'
import { allowAmount } from './limits.ts'
import { lockCheckMoney } from './money.ts'
import { isHandedOver, outstanding } from './owed.ts'
import { tillCheckOf } from './receipts.ts'
import { credit, credited, give, type Lines, onAccountFirst, plan, sourcesWhere } from './refunds.ts'
import { tillSettings } from './settings.ts'

/** A credit note made away from the till. Nobody there can hand money over, so it is written down as owed. */
export async function creditInvoice(
  ctx: Ctx,
  invoiceId: string,
  input: {
    refundId: string
    lines?: Lines
    reason: string
    /** What was paid online is sent back by the system, with nobody pressing anything. */
    byItself?: boolean
  },
): Promise<{ creditNoteId: string; number: string; owedFils: number }> {
  const { invoice } = await getInvoice(ctx, invoiceId)
  const tillCheck = await tillCheckOf(ctx, invoiceId)
  const checkId = tillCheck ?? invoice.checkId ?? invoiceId
  await lockCheckMoney(ctx, checkId)
  const before = await ctx.tx
    .selectFrom('payments.owedRefund')
    .select(['invoiceId', 'creditNoteId', 'creditNoteNumber', 'amountFils'])
    .where('id', '=', input.refundId)
    .executeTakeFirst()
  if (before) {
    if (before.invoiceId !== invoiceId) {
      throw invalid('payment_reused', 'This payment number was used for something else')
    }
    return {
      creditNoteId: before.creditNoteId,
      number: before.creditNoteNumber,
      owedFils: before.amountFils,
    }
  }
  // A walk-out's debt is kept against its bill: it moves with the credit note.
  const follow = await creditFollower(ctx, invoice.orderId)
  const paymentIds = tillCheck
    ? (await sourcesWhere(ctx, { checkId })).map((s) => s.id)
    : invoice.payments.map((p) => p.paymentId)
  const { note, parts } = tillCheck
    ? await credit(ctx, invoiceId, input.lines, input.reason, false, follow !== null)
    : await creditElsewhere(ctx, { invoiceId, checkId, paymentIds, accountFirst: follow !== null, ...input })
  await follow?.(credited(note, parts))
  const accounts = parts.filter((p) => !isHandedOver(p.source.method))
  if (accounts.length) {
    await give(ctx, accounts, {
      requestId: input.refundId,
      reason: input.reason,
      creditNoteId: note.id,
      cardDone: false,
    })
  }
  const handed = parts.filter((p) => isHandedOver(p.source.method))
  const owedFils = handed.reduce((s, p) => s + p.amountFils, 0)
  await ctx.tx
    .insertInto('payments.owedRefund')
    .values({
      id: input.refundId,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      checkId,
      paymentIds,
      parts: json(handed.map((p) => ({ paymentId: p.source.id, fils: p.amountFils }))),
      invoiceId,
      invoiceNumber: invoice.number,
      creditNoteId: note.id,
      creditNoteNumber: note.number,
      customer: invoice.buyer?.name ?? null,
      reason: input.reason,
      amountFils: owedFils,
      at: ctx.now.toISOString(),
      byItself: input.byItself ?? false,
    })
    .execute()
  if (input.byItself && owedFils > 0) await ctx.emit('payments.send_back', { owedId: input.refundId })
  await ctx.audit('payments.refund_owed', {
    entity: 'invoice',
    entityId: invoiceId,
    details: { creditNote: note.number, amountFils: owedFils },
  })
  await ctx.live('payments', { id: checkId })
  return { creditNoteId: note.id, number: note.number, owedFils }
}

/** For an invoice the till did not make, such as an event's: the money is in the payments the invoice names. */
async function creditElsewhere(
  ctx: Ctx,
  input: {
    invoiceId: string
    checkId: string
    paymentIds: string[]
    lines?: Lines
    reason: string
    accountFirst: boolean
  },
) {
  const { invoiceId, reason, lines } = input
  const note = await issueCreditNote(ctx, { invoiceId, reason, lines })
  const { left } = await getInvoice(ctx, invoiceId)
  const sources = await sourcesWhere(ctx, { paymentIds: input.paymentIds })
  const held = sources.reduce((s, p) => s + p.leftFils, 0)
  const all = Object.values(left).every((qty) => qty <= 0)
  const total = Math.max(0, all ? held : Math.min(held, note.totals.totalFils))
  return { note, parts: plan(input.accountFirst ? onAccountFirst(sources) : sources, total, false) }
}

/** What is left to hand over of one owed row, payment by payment, as it was set aside. */
export async function partsToGive(ctx: Ctx, row: { id: string; paymentIds: string[]; parts: unknown }) {
  const sources = await sourcesWhere(ctx, { paymentIds: row.paymentIds }, row.id)
  const gone = await ctx.tx
    .selectFrom('payments.refund')
    .select(['paymentId', 'amountFils'])
    .where('requestId', '=', row.id)
    .union((eb) =>
      eb
        .selectFrom('payments.attempt')
        .select([sql<string>`reference::uuid`.as('paymentId'), 'amountFils'])
        .where('kind', '=', 'refund')
        .where('state', '=', 'in_doubt')
        .where('referenceId', '=', row.id),
    )
    .execute()
  return (row.parts as { paymentId: string; fils: number }[]).flatMap((part) => {
    const source = sources.find((s) => s.id === part.paymentId)
    const done = gone.filter((g) => g.paymentId === part.paymentId).reduce((s, g) => s + g.amountFils, 0)
    const amountFils = Math.min(part.fils - done, source?.leftFils ?? 0)
    return source && amountFils > 0 ? [{ source, amountFils, tipFils: 0 }] : []
  })
}

export async function owedRefunds(ctx: Ctx): Promise<OwedRefund[]> {
  const list: OwedRefund[] = []
  for (const row of await outstanding(ctx)) {
    const parts = await partsToGive(ctx, row)
    list.push({
      id: row.id,
      at: row.at,
      invoiceId: row.invoiceId,
      invoiceNumber: row.invoiceNumber,
      creditNoteId: row.creditNoteId,
      creditNoteNumber: row.creditNoteNumber,
      customer: row.customer,
      reason: row.reason,
      owedFils: row.owedFils,
      methods: [...new Set(parts.map((p) => p.source.method as PaymentMethod))],
    })
  }
  return list
}

/** Hands over what is owed, each part the way it was paid. */
export async function giveOwed(ctx: Ctx, id: string, input: { cardDone: boolean }): Promise<RefundResult> {
  const row = await ctx.tx
    .selectFrom('payments.owedRefund')
    .select('checkId')
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!row) throw notFound('Refund')
  await lockCheckMoney(ctx, row.checkId)
  const [owed] = await outstanding(ctx, { id })
  if (!owed) throw conflict('nothing_owed', 'This money has been given back already')
  const parts = await partsToGive(ctx, owed)
  const total = parts.reduce((s, p) => s + p.amountFils, 0)
  if (total !== owed.owedFils) {
    throw conflict('not_that_much_here', 'This branch did not take that much for this account')
  }
  await allowAmount(ctx, total, (await tillSettings(ctx)).refundLimitFils, 'payments.refund_large')
  const result = await give(ctx, parts, {
    requestId: id,
    reason: owed.reason,
    creditNoteId: owed.creditNoteId,
    cardDone: input.cardDone,
  })
  await ctx.live('payments', { id: owed.checkId })
  return { creditNoteId: owed.creditNoteId, totalFils: total, ...result }
}
