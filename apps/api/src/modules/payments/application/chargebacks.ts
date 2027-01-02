import type { Chargeback, ChargebackDetail, ChargebackInput } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { protectFile } from '../../../platform/files.ts'
import { holdValue } from '../../guests/index.ts'
import { historyDetail } from '../../ordering/index.ts'
import { receiptDocument } from '../../tax/index.ts'
import { lockCheckMoney, today } from './money.ts'

const query = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('payments.chargeback as c')
    .innerJoin('payments.payment as p', 'p.id', 'c.paymentId')
    .select([
      'c.id',
      'c.paymentId',
      'c.amountFils',
      'c.feeFils',
      'c.receivedOn',
      'c.answerBy',
      'c.reason',
      'c.moneyTaken',
      'c.state',
      'c.closedOn',
      'c.note',
      'c.fileIds',
      'c.recordedByName as recordedBy',
      'p.method',
      'p.takenAt',
      'p.takenByName as takenBy',
      'p.providerRef as slip',
      'p.checkId',
    ])
    .where('c.branchId', '=', ctx.branch)

type Row = Awaited<ReturnType<ReturnType<typeof query>['execute']>>[number]

/** The newest invoice of each bill, which is the one that stands. */
async function invoicesOf(ctx: Ctx, checkIds: readonly string[]) {
  const rows = checkIds.length
    ? await ctx.tx
        .selectFrom('payments.receipt')
        .select(['checkId', 'id', 'number'])
        .where('checkId', 'in', checkIds)
        .orderBy('at')
        .orderBy('number')
        .execute()
    : []
  return new Map(rows.map((r) => [r.checkId, r]))
}

function viewOf(row: Row, invoice: { number: string } | undefined): Chargeback {
  const { checkId: _, method, state, ...rest } = row
  return {
    ...rest,
    method: method as Chargeback['method'],
    state: state as Chargeback['state'],
    invoiceNumber: invoice?.number ?? null,
  }
}

export async function listChargebacks(ctx: Ctx): Promise<Chargeback[]> {
  const rows = await query(ctx).orderBy('c.receivedOn', 'desc').orderBy('c.id', 'desc').execute()
  const invoices = await invoicesOf(
    ctx,
    rows.flatMap((r) => r.checkId ?? []),
  )
  return rows.map((row) => viewOf(row, invoices.get(row.checkId ?? '')))
}

export async function chargebackDetail(ctx: Ctx, id: string): Promise<ChargebackDetail> {
  const row = await query(ctx).where('c.id', '=', id).executeTakeFirst()
  if (!row) throw notFound('Chargeback')
  const invoice = (await invoicesOf(ctx, row.checkId ? [row.checkId] : [])).get(row.checkId ?? '')
  // A payment for a bill names its check; the check names its order.
  const check = row.checkId
    ? await ctx.tx
        .selectFrom('payments.payment')
        .select('orderId')
        .where('id', '=', row.paymentId)
        .executeTakeFirst()
    : undefined
  return {
    chargeback: viewOf(row, invoice),
    invoice: invoice ? await receiptDocument(ctx, invoice.id) : null,
    order: check?.orderId ? await historyDetail(ctx, check.orderId) : null,
  }
}

const isStoredValue = (purpose: string) => purpose === 'gift_card' || purpose === 'store_credit'

const announce = async (
  ctx: Ctx,
  c: { id: string; moneyTaken: boolean; amountFils: number; feeFils: number },
  stage: 'taken' | 'won' | 'lost',
  method: 'card' | 'online',
  date: string,
) => {
  await ctx.emit('payments.chargeback', {
    chargebackId: c.id,
    stage,
    moneyTaken: c.moneyTaken,
    method,
    amountFils: c.amountFils,
    feeFils: c.feeFils,
    date,
  })
  await ctx.live('payments', { id: c.id })
}

/** Writes down a case. Sent again with the same id it changes nothing. */
export async function recordChargeback(
  ctx: Ctx,
  id: string,
  input: Required<Omit<ChargebackInput, 'answerBy'>> & { answerBy?: string | null | undefined },
) {
  const payment = await ctx.tx
    .selectFrom('payments.payment')
    .select(['id', 'method', 'amountFils', 'tipFils', 'checkId', 'purpose', 'referenceId'])
    .where('id', '=', input.paymentId)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!payment) throw notFound('Payment')
  await lockCheckMoney(ctx, payment.checkId ?? payment.id)
  if (await ctx.tx.selectFrom('payments.chargeback').select('id').where('id', '=', id).executeTakeFirst())
    return
  if (payment.method !== 'card' && payment.method !== 'online') {
    throw invalid('not_card_money', 'Only card and online money can be taken back by a card company')
  }

  const gone = await ctx.tx
    .selectFrom('payments.refund')
    .select(['amountFils', 'tipFils'])
    .where('paymentId', '=', payment.id)
    .execute()
  const disputed = await ctx.tx
    .selectFrom('payments.chargeback')
    .select('amountFils')
    .where('paymentId', '=', payment.id)
    // A case that was won gave the money back, and the company cannot ask for it again under this one.
    .where('state', '<>', 'won')
    .execute()
  const left =
    payment.amountFils +
    payment.tipFils -
    gone.reduce((s, r) => s + r.amountFils + r.tipFils, 0) -
    disputed.reduce((s, c) => s + c.amountFils, 0)
  if (input.amountFils > left) {
    throw conflict('too_much', 'That is more than is left of this payment', { leftFils: left })
  }

  await ctx.tx
    .insertInto('payments.chargeback')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      paymentId: payment.id,
      amountFils: input.amountFils,
      feeFils: input.feeFils,
      receivedOn: input.receivedOn,
      answerBy: input.answerBy ?? null,
      reason: input.reason,
      moneyTaken: input.moneyTaken,
      recordedByName: ctx.actor.name,
    })
    .execute()
  // What was bought with the disputed money must not be spent while the card company holds it.
  if (isStoredValue(payment.purpose)) await holdValue(ctx, payment.referenceId, true)
  if (input.moneyTaken) {
    await announce(ctx, { ...input, id }, 'taken', payment.method, input.receivedOn)
  } else {
    await ctx.live('payments', { id })
  }
  await ctx.audit('payments.chargeback_recorded', {
    entity: 'payment',
    entityId: payment.id,
    details: { amountFils: input.amountFils, reason: input.reason },
  })
}

async function openCase(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .selectFrom('payments.chargeback')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Chargeback')
  return row
}

export async function addEvidence(
  ctx: Ctx,
  id: string,
  input: { fileIds: string[]; note?: string | null | undefined },
) {
  const row = await openCase(ctx, id)
  for (const fileId of input.fileIds.filter((f) => !row.fileIds.includes(f))) {
    await protectFile(ctx, fileId, 'payments.chargebacks')
  }
  // Evidence is only added: what was once handed to the card company stays on the case.
  const fileIds = [...new Set([...row.fileIds, ...input.fileIds])]
  await ctx.tx
    .updateTable('payments.chargeback')
    .set({ fileIds, note: input.note ?? row.note })
    .where('id', '=', id)
    .execute()
  await ctx.audit('payments.chargeback_evidence', {
    entity: 'payment',
    entityId: row.paymentId,
    details: { files: fileIds.length },
  })
  await ctx.live('payments', { id })
}

export async function closeChargeback(ctx: Ctx, id: string, result: 'won' | 'lost') {
  const row = await openCase(ctx, id)
  if (row.state !== 'open') throw conflict('already_closed', 'This case is already closed')
  const payment = await ctx.tx
    .selectFrom('payments.payment')
    .select(['method', 'purpose', 'referenceId'])
    .where('id', '=', row.paymentId)
    .executeTakeFirstOrThrow()
  const day = await today(ctx)
  await ctx.tx
    .updateTable('payments.chargeback')
    .set({ state: result, closedOn: day })
    .where('id', '=', id)
    .execute()
  if (result === 'won' && isStoredValue(payment.purpose)) {
    // Another case on the same money may still stand.
    const others = await ctx.tx
      .selectFrom('payments.chargeback')
      .select('id')
      .where('paymentId', '=', row.paymentId)
      .where('state', '<>', 'won')
      .executeTakeFirst()
    if (!others) await holdValue(ctx, payment.referenceId, false)
  }
  await announce(ctx, row, result, payment.method as 'card' | 'online', day)
  await ctx.audit(`payments.chargeback_${result}`, {
    entity: 'payment',
    entityId: row.paymentId,
    details: { amountFils: row.amountFils },
  })
}
