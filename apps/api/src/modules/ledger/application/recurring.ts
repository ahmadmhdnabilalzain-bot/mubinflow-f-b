import type { Cheque, Recurring, RecurringInput } from '@mubinflow/contracts'
import { allocate } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { addMonths, monthOf, monthRange } from '../domain/periods.ts'
import { accountIds, listAccounts, within } from './accounts.ts'
import { writeEntry } from './journal.ts'
import { claimableVat } from './vat.ts'

const monthsOf = (startsOn: string, months: number) =>
  Array.from({ length: months }, (_, i) => addMonths(monthOf(startsOn), i))

const equal = (total: number, months: number) =>
  allocate(
    total,
    Array.from({ length: months }, () => 1),
  )

export async function addRecurring(ctx: Ctx, input: RecurringInput, today: string): Promise<void> {
  within(ctx, 'ledger.pay_suppliers', input.branchId)
  if (input.vatFils >= input.totalFils) throw invalid('vat_too_big', 'VAT is more than the amount')
  if (input.asset && input.payments.length) {
    throw invalid('asset_paid_once', 'Equipment is recorded as paid from the bank')
  }
  const planned = input.payments.reduce((s, p) => s + p.amountFils, 0)
  if (input.payments.length && planned !== input.totalFils) {
    throw invalid('payments_differ', 'The payments must add up to the total')
  }
  const ids = await accountIds(ctx)
  const accountId = input.asset ? ids.depreciation : input.accountId
  const account = (await listAccounts(ctx)).find((a) => a.id === accountId)
  if (account?.type !== 'expense') throw invalid('not_expense', 'Choose a kind of cost')
  const id = ctx.newId()
  await ctx.tx
    .insertInto('ledger.recurring')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: input.branchId,
      name: input.name,
      accountId,
      totalFils: input.totalFils,
      vatFils: input.vatFils,
      startsOn: input.startsOn,
      months: input.months,
      payMonthly: !input.asset && input.payments.length === 0,
      asset: input.asset,
    })
    .execute()
  if (input.asset) {
    const vatFils = await claimableVat(ctx, input.vatFils)
    const net = input.totalFils - vatFils
    const paid = await writeEntry(ctx, {
      sourceType: 'recurring_pay',
      sourceKey: `${id}:asset`,
      date: input.startsOn,
      memoKey: 'recurring_paid',
      memo: { name: input.name },
      branchId: input.branchId,
      lines: [
        { accountId: ids.equipment, fils: net },
        { accountId: ids.vat_input, fils: vatFils },
        { accountId: ids.bank, fils: -input.totalFils },
      ],
    })
    if (paid && vatFils > 0) {
      await ctx.emit('ledger.expense_recorded', {
        sourceId: paid,
        date: input.startsOn,
        description: input.name,
        supplierName: input.name,
        netFils: net,
        vatFils,
        paidInCashFils: 0,
      })
    }
  }
  if (input.payments.length) {
    const vat = allocate(
      input.vatFils,
      input.payments.map((p) => p.amountFils),
    )
    await ctx.tx
      .insertInto('ledger.cheque')
      .values(
        input.payments.map((p, i) => ({
          id: ctx.newId(),
          companyId: ctx.companyId,
          branchId: input.branchId,
          direction: 'given' as const,
          purpose: 'recurring' as const,
          number: p.number ?? null,
          bankName: input.bankName ?? null,
          date: p.date,
          amountFils: p.amountFils,
          vatFils: vat[i] ?? 0,
          party: input.name,
          recurringId: id,
        })),
      )
      .execute()
  }
  await ctx.audit('ledger.recurring_added', {
    entity: 'recurring',
    entityId: id,
    details: { name: input.name, totalFils: input.totalFils },
  })
  await recognise(ctx, today)
}

/**
 * Books the share of every month that has begun: the cost, and for agreements paid monthly also the payment.
 * Runs daily; each month is booked once.
 */
export async function recognise(ctx: Ctx, today: string): Promise<void> {
  const ids = await accountIds(ctx)
  const rows = await ctx.tx.selectFrom('ledger.recurring').selectAll().execute()
  for (const r of rows) {
    const claimable = await claimableVat(ctx, r.vatFils)
    const costs = equal(r.totalFils - claimable, r.months)
    const vats = equal(claimable, r.months)
    for (const [i, month] of monthsOf(r.startsOn, r.months).entries()) {
      const range = monthRange(month)
      if (range.from > today || (r.stoppedOn && range.from > r.stoppedOn)) break
      const cost = costs[i] ?? 0
      const vat = vats[i] ?? 0
      await writeEntry(ctx, {
        sourceType: 'recurring',
        sourceKey: `${r.id}:${month}`,
        date: range.from,
        memoKey: 'recurring',
        memo: { name: r.name },
        branchId: r.branchId,
        spread: range,
        lines: [
          { accountId: r.accountId, fils: cost },
          { accountId: r.asset ? ids.accumulated_depreciation : ids.prepaid, fils: -cost },
        ],
      })
      if (!r.payMonthly) continue
      const paid = await writeEntry(ctx, {
        sourceType: 'recurring_pay',
        sourceKey: `${r.id}:${month}`,
        date: range.from,
        memoKey: 'recurring_paid',
        memo: { name: r.name },
        branchId: r.branchId,
        lines: [
          { accountId: ids.prepaid, fils: cost },
          { accountId: ids.vat_input, fils: vat },
          { accountId: ids.bank, fils: -(cost + vat) },
        ],
      })
      if (paid && vat > 0) {
        await ctx.emit('ledger.expense_recorded', {
          sourceId: paid,
          date: range.from,
          description: r.name,
          supplierName: r.name,
          netFils: cost,
          vatFils: vat,
          paidInCashFils: 0,
        })
      }
    }
  }
}

export async function listRecurring(ctx: Ctx, today: string): Promise<Recurring[]> {
  const rows = await ctx.tx
    .selectFrom('ledger.recurring as r')
    .innerJoin('ledger.account as a', 'a.id', 'r.accountId')
    .selectAll('r')
    .select(['a.name as accountName', 'a.nameAr as accountNameAr'])
    .orderBy('r.startsOn', 'desc')
    .execute()
  const pending = await ctx.tx
    .selectFrom('ledger.cheque')
    .select(['recurringId', 'date', 'amountFils'])
    .where('status', '=', 'pending')
    .where('recurringId', 'is not', null)
    .orderBy('date')
    .execute()
  return rows
    .filter(
      (r) =>
        ctx.actor.everywhere.has('ledger.view') ||
        ctx.actor.kind === 'system' ||
        (r.branchId && ctx.actor.byBranch.get(r.branchId)?.has('ledger.view')),
    )
    .map((r) => {
      const endsOn = monthRange(addMonths(monthOf(r.startsOn), r.months - 1)).to
      const monthly = equal(r.asset ? r.totalFils - r.vatFils : r.totalFils, r.months)[0] ?? 0
      const nextMonth = monthsOf(r.startsOn, r.months).find((m) => `${m}-01` > today)
      const next = pending.find((p) => p.recurringId === r.id)
      return {
        id: r.id,
        name: r.name,
        accountName: r.accountName,
        accountNameAr: r.accountNameAr,
        branchId: r.branchId,
        totalFils: r.totalFils,
        monthlyFils: monthly,
        startsOn: r.startsOn,
        endsOn,
        stopped: !!r.stoppedOn,
        nextPayment:
          r.stoppedOn !== null
            ? null
            : next
              ? { date: next.date, amountFils: next.amountFils }
              : r.payMonthly && nextMonth
                ? { date: `${nextMonth}-01`, amountFils: monthly }
                : null,
      }
    })
}

export async function stopRecurring(ctx: Ctx, id: string, today: string): Promise<void> {
  const row = await ctx.tx
    .selectFrom('ledger.recurring')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Repeating cost')
  within(ctx, 'ledger.pay_suppliers', row.branchId)
  if (row.stoppedOn) throw conflict('already_stopped', 'This cost is already stopped')
  await ctx.tx.updateTable('ledger.recurring').set({ stoppedOn: today }).where('id', '=', id).execute()
  await ctx.tx
    .updateTable('ledger.cheque')
    .set({ status: 'cancelled' })
    .where('recurringId', '=', id)
    .where('status', '=', 'pending')
    .execute()
  await ctx.audit('ledger.recurring_stopped', { entity: 'recurring', entityId: id })
}

export async function listCheques(ctx: Ctx): Promise<Cheque[]> {
  const rows = await ctx.tx.selectFrom('ledger.cheque').selectAll().orderBy('date').orderBy('id').execute()
  return rows.map((r) => ({
    id: r.id,
    direction: r.direction,
    number: r.number,
    bankName: r.bankName,
    date: r.date,
    amountFils: r.amountFils,
    party: r.party,
    status: r.status,
    clearedOn: r.clearedOn,
  }))
}
