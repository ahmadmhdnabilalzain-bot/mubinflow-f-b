import { createHash } from 'node:crypto'
import type { OpenBill, ReceivedChequeInput, SupplierPayInput, SupplierPayment } from '@mubinflow/contracts'
import { addDays, formatAed, localDate } from '@mubinflow/core'
import { sql } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { accountIds, within } from './accounts.ts'
import { byCompany } from './entity-lines.ts'
import { returnReceipt } from './house-accounts.ts'
import { writeEntry } from './journal.ts'
import { claimableVat } from './vat.ts'

export async function openBills(ctx: Ctx): Promise<OpenBill[]> {
  within(ctx, 'ledger.pay_suppliers', null)
  return unpaidBills(ctx)
}

export async function unpaidBills(ctx: Ctx): Promise<OpenBill[]> {
  const open = sql<number>`(b.total_fils - coalesce((select sum(s.amount_fils) from ledger.settlement s where s.bill_id = b.id), 0))::bigint`
  const rows = await ctx.tx
    .selectFrom('ledger.bill as b')
    .select([
      'b.id',
      'b.supplierId',
      'b.supplierName',
      'b.supplierNameAr',
      'b.number',
      'b.date',
      'b.dueDate',
      'b.totalFils',
      open.as('openFils'),
    ])
    .where(sql<boolean>`${open} <> 0`)
    .orderBy('b.dueDate')
    .orderBy('b.supplierName')
    .orderBy('b.date')
    .orderBy('b.number')
    .execute()
  return setAgainst(rows)
}

/**
 * A bill credited after it was paid is money the supplier owes back. It is set against what is still owed to the same
 * supplier, the bill due first first, so that the same money is not paid again. Worked out each time: nothing is
 * moved between bills.
 */
function setAgainst(rows: OpenBill[]): OpenBill[] {
  const credit = new Map<string, number>()
  for (const r of rows) {
    if (r.openFils < 0) credit.set(r.supplierId, (credit.get(r.supplierId) ?? 0) - r.openFils)
  }
  return rows.flatMap((r) => {
    const held = credit.get(r.supplierId) ?? 0
    const used = Math.max(0, Math.min(held, r.openFils))
    credit.set(r.supplierId, held - used)
    return r.openFils - used > 0 ? [{ ...r, openFils: r.openFils - used }] : []
  })
}

/** Pays one supplier for several bills at once, never more than is open, also when two people pay together. */
export async function pay(ctx: Ctx, input: SupplierPayInput): Promise<SupplierPayment> {
  within(ctx, 'ledger.pay_suppliers', null)
  await ctx.lock('ledger.payables')
  if (input.method === 'cheque' && (!input.chequeDate || !input.reference)) {
    throw invalid('cheque_details', 'Enter the cheque number and the date written on it')
  }
  const open = await openBills(ctx)
  const chosen = input.bills.map((b) => {
    const bill = open.find((o) => o.id === b.billId)
    if (!bill || b.amountFils > bill.openFils) {
      throw conflict('more_than_open', 'More than is still open on this bill. Refresh and try again')
    }
    return { ...bill, amountFils: b.amountFils }
  })
  if (new Set(input.bills.map((b) => b.billId)).size !== chosen.length) {
    throw invalid('bill_twice', 'A bill is listed twice')
  }
  const first = chosen[0] as (typeof chosen)[number]
  if (chosen.some((b) => b.supplierId !== first.supplierId)) {
    throw invalid('one_supplier', 'One payment goes to one supplier')
  }
  const total = chosen.reduce((s, b) => s + b.amountFils, 0)
  const id = ctx.newId()
  const chequeDate = input.method === 'cheque' ? (input.chequeDate ?? null) : null
  await ctx.tx
    .insertInto('ledger.payment')
    .values({
      id,
      companyId: ctx.companyId,
      supplierId: first.supplierId,
      supplierName: first.supplierName,
      date: input.date,
      method: input.method,
      reference: input.reference ?? null,
      chequeDate,
      totalFils: total,
    })
    .execute()
  await ctx.tx
    .insertInto('ledger.settlement')
    .values(
      chosen.map((b) => ({
        id: ctx.newId(),
        companyId: ctx.companyId,
        billId: b.id,
        sourceId: id,
        kind: 'payment' as const,
        amountFils: b.amountFils,
      })),
    )
    .execute()
  const ids = await accountIds(ctx)
  const from = { bank: ids.bank, cash: ids.cash_safe, cheque: ids.cheques_issued }[input.method]
  await writeEntry(
    ctx,
    {
      sourceType: 'supplier_payment',
      sourceKey: id,
      date: input.date,
      memoKey: 'supplier_paid',
      memo: { supplier: first.supplierName },
      branchId: null,
      // Each company's bills are cleared in its own books, whichever of them the one payment covers.
      lines: (await byCompany(ctx, await whereBilled(ctx, chosen))).flatMap((s) => [
        { accountId: ids.payables, fils: s.fils, partyId: first.supplierId, entityId: s.entityId },
        { accountId: from, fils: -s.fils, entityId: s.entityId },
      ]),
    },
    true,
  )
  if (input.method === 'cheque') {
    await ctx.tx
      .insertInto('ledger.cheque')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        direction: 'given',
        purpose: 'supplier',
        number: input.reference ?? null,
        bankName: input.bankName ?? null,
        date: chequeDate as string,
        amountFils: total,
        party: first.supplierName,
        paymentId: id,
      })
      .execute()
  }
  await ctx.emit('ledger.supplier_paid', {
    paymentId: id,
    supplierId: first.supplierId,
    date: input.date,
    method: input.method,
    bills: chosen.map((b) => ({ billId: b.id, amountFils: b.amountFils })),
  })
  await ctx.audit('ledger.supplier_paid', {
    entity: 'payment',
    entityId: id,
    details: { supplier: first.supplierName, totalFils: total, method: input.method },
  })
  return getPayment(ctx, id)
}

export async function getPayment(ctx: Ctx, id: string): Promise<SupplierPayment> {
  within(ctx, 'ledger.pay_suppliers', null)
  const payment = await ctx.tx
    .selectFrom('ledger.payment')
    .selectAll()
    .where('id', '=', id)
    .executeTakeFirst()
  if (!payment) throw notFound('Payment')
  const bills = await ctx.tx
    .selectFrom('ledger.settlement as s')
    .innerJoin('ledger.bill as b', 'b.id', 's.billId')
    .select(['b.number', 'b.date', 's.amountFils'])
    .where('s.sourceId', '=', id)
    .where('s.kind', '=', 'payment')
    .orderBy('b.date')
    .execute()
  return {
    id,
    supplierName: payment.supplierName,
    date: payment.date,
    method: payment.method,
    reference: payment.reference,
    chequeDate: payment.chequeDate,
    totalFils: payment.totalFils,
    bills,
  }
}

/** The branch and date of each bill paid, which say whose bill it is. */
async function whereBilled(
  ctx: Ctx,
  paid: readonly { id: string; amountFils: number }[],
): Promise<{ branchId: string | null; date: string; fils: number }[]> {
  const bills = await ctx.tx
    .selectFrom('ledger.bill')
    .select(['id', 'branchId', 'date'])
    .where(
      'id',
      'in',
      paid.map((p) => p.id),
    )
    .execute()
  return paid.map((p) => {
    const bill = bills.find((b) => b.id === p.id)
    return { branchId: bill?.branchId ?? null, date: bill?.date ?? '', fils: p.amountFils }
  })
}

/** A customer hands over a cheque dated in the future for what they owe. */
export async function receiveCheque(
  ctx: Ctx,
  input: z.infer<typeof ReceivedChequeInput>,
  today: string,
): Promise<void> {
  within(ctx, 'ledger.pay_suppliers', input.branchId)
  const ids = await accountIds(ctx)
  const id = ctx.newId()
  const entryId = await writeEntry(
    ctx,
    {
      sourceType: 'cheque_received',
      sourceKey: id,
      date: today,
      memoKey: 'cheque_received',
      memo: { party: input.party },
      branchId: input.branchId,
      lines: [
        { accountId: ids.cheques_received, fils: input.amountFils },
        { accountId: ids.house_receivable, fils: -input.amountFils },
      ],
    },
    true,
  )
  await ctx.tx
    .insertInto('ledger.cheque')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: input.branchId,
      direction: 'received',
      purpose: 'customer',
      number: input.number,
      bankName: input.bankName ?? null,
      date: input.date,
      amountFils: input.amountFils,
      party: input.party,
      entryId,
    })
    .execute()
}

/**
 * What happened to a waiting cheque. Returns the journal entry of a cleared one, so a bank line can be
 * matched to it.
 */
export async function settleCheque(
  ctx: Ctx,
  id: string,
  action: 'clear' | 'bounce' | 'cancel',
  date: string,
): Promise<string | null> {
  const cheque = await ctx.tx
    .selectFrom('ledger.cheque')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (!cheque) throw notFound('Cheque')
  within(ctx, 'ledger.pay_suppliers', cheque.branchId)
  if (cheque.status !== 'pending') throw conflict('cheque_done', 'This cheque is already dealt with')
  const ids = await accountIds(ctx)
  const amount = cheque.amountFils
  const vatFils = await claimableVat(ctx, cheque.vatFils)
  const cleared = action === 'clear'
  const lines: { accountId: string; fils: number; entityId?: string | null }[] = []
  if (cheque.direction === 'received') {
    lines.push(
      { accountId: cleared ? ids.bank : ids.house_receivable, fils: amount },
      { accountId: ids.cheques_received, fils: -amount },
    )
    // The cheque stays with the company it was made out to.
    if (cheque.houseAccountId && cheque.paymentId) {
      const receipt = await ctx.tx
        .selectFrom('ledger.receipt')
        .select('entityId')
        .where('id', '=', cheque.paymentId)
        .executeTakeFirst()
      for (const line of lines) line.entityId = receipt?.entityId
    }
  } else if (cheque.purpose === 'supplier') {
    const paid = cheque.paymentId
      ? await ctx.tx
          .selectFrom('ledger.settlement')
          .select(['billId as id', 'amountFils'])
          .where('sourceId', '=', cheque.paymentId)
          .where('kind', '=', 'payment')
          .execute()
      : []
    const shares = paid.length
      ? await byCompany(ctx, await whereBilled(ctx, paid))
      : [{ entityId: undefined, fils: amount }]
    for (const s of shares) {
      lines.push(
        { accountId: ids.cheques_issued, fils: s.fils, entityId: s.entityId },
        { accountId: cleared ? ids.bank : ids.payables, fils: -s.fils, entityId: s.entityId },
      )
    }
  } else if (cleared) {
    lines.push(
      { accountId: ids.prepaid, fils: amount - vatFils },
      { accountId: ids.vat_input, fils: vatFils },
      { accountId: ids.bank, fils: -amount },
    )
  }
  const entryId = await writeEntry(
    ctx,
    {
      // Money sent from the bank reads as a payment in the journal, not as a cheque somebody will look for.
      sourceType: cheque.transfer ? 'recurring_pay' : `cheque_${action}`,
      sourceKey: id,
      date,
      memoKey: cheque.transfer ? 'recurring_paid' : `cheque_${action}`,
      memo: cheque.transfer ? { name: cheque.party } : { party: cheque.party, number: cheque.number ?? '' },
      branchId: cheque.branchId,
      lines,
    },
    true,
  )
  await ctx.tx
    .updateTable('ledger.cheque')
    .set({
      status: cleared ? 'cleared' : action === 'bounce' ? 'bounced' : 'cancelled',
      clearedOn: cleared ? date : null,
      claimedVatFils: cleared ? vatFils : null,
    })
    .where('id', '=', id)
    .execute()
  if (!cleared && cheque.houseAccountId && cheque.paymentId) {
    await returnReceipt(ctx, cheque.paymentId, cheque.houseAccountId, date)
  }
  if (cleared && cheque.purpose === 'recurring' && vatFils > 0) {
    await ctx.emit('ledger.expense_recorded', {
      sourceId: id,
      date,
      description: cheque.party,
      supplierName: cheque.party,
      netFils: amount - vatFils,
      vatFils,
      paidInCashFils: 0,
    })
  }
  // A cheque to a supplier that did not go through leaves the bills open again.
  if (!cleared && cheque.paymentId && cheque.purpose === 'supplier') {
    const settled = await ctx.tx
      .selectFrom('ledger.settlement')
      .select(['billId', 'amountFils'])
      .where('sourceId', '=', cheque.paymentId)
      .where('kind', '=', 'payment')
      .execute()
    await ctx.tx
      .insertInto('ledger.settlement')
      .values(
        settled.map((s) => ({
          id: ctx.newId(),
          companyId: ctx.companyId,
          billId: s.billId,
          sourceId: cheque.paymentId as string,
          kind: 'returned' as const,
          amountFils: -s.amountFils,
        })),
      )
      .execute()
    const payment = await ctx.tx
      .selectFrom('ledger.payment')
      .select('supplierId')
      .where('id', '=', cheque.paymentId)
      .executeTakeFirstOrThrow()
    await ctx.emit('ledger.supplier_paid', {
      paymentId: cheque.paymentId,
      supplierId: payment.supplierId,
      date,
      method: 'cheque',
      bills: settled.map((s) => ({ billId: s.billId, amountFils: -s.amountFils })),
    })
  }
  await ctx.audit(cheque.transfer ? 'ledger.cost_paid' : `ledger.cheque_${action}`, {
    entity: 'cheque',
    entityId: id,
    details: { party: cheque.party, amountFils: amount },
  })
  return entryId
}

const SOON_DAYS = 3

/**
 * Says which supplier bills are due within three days or overdue. One message, sent again only when the set of such
 * bills changes, so that it never becomes noise.
 */
export async function remindOfDueBills(ctx: Ctx): Promise<void> {
  const today = localDate(ctx.now)
  const due = (await unpaidBills(ctx)).filter((b) => b.dueDate <= addDays(today, SOON_DAYS))
  if (due.length === 0) return
  const overdue = due.filter((b) => b.dueDate < today).length
  const which = createHash('sha256')
    .update(
      due
        .map((b) => `${b.id}:${b.dueDate < today}`)
        .sort()
        .join(),
    )
    .digest('hex')
    .slice(0, 32)
  await ctx.notify({
    kind: 'ledger.bills_due',
    severity: overdue ? 'warning' : 'info',
    branchId: null,
    params: {
      count: due.length,
      overdue,
      amount: formatAed(due.reduce((s, b) => s + Number(b.openFils), 0)),
    },
    link: '/money/pay-suppliers',
    permission: 'ledger.pay_suppliers',
    dedupeKey: `ledger.bills_due:${which}`,
  })
}
