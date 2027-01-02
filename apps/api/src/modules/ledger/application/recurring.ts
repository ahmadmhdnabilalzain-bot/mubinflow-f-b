import type { Cheque, Recurring, RecurringInput } from '@mubinflow/contracts'
import { allocate } from '@mubinflow/core'
import { type Selectable, sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import type { DB } from '../../../platform/db-types.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { addMonths, monthOf, monthRange } from '../domain/periods.ts'
import { accountIds, listAccounts, within } from './accounts.ts'
import { depreciate } from './assets.ts'
import { writeEntry } from './journal.ts'
import { settleCheque } from './payables.ts'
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
  if (input.paidNow && input.payments.length) {
    throw invalid('paid_twice', 'Either it is paid in full now or by the cheques listed')
  }
  const planned = input.payments.reduce((s, p) => s + p.amountFils, 0)
  if (input.payments.length && planned !== input.totalFils) {
    throw invalid('payments_differ', 'The payments must add up to the total')
  }
  const account = (await listAccounts(ctx)).find((a) => a.id === input.accountId)
  if (account?.type !== 'expense') throw invalid('not_expense', 'Choose a kind of cost')
  const id = ctx.newId()
  await ctx.tx
    .insertInto('ledger.recurring')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: input.branchId,
      name: input.name,
      accountId: input.accountId,
      totalFils: input.totalFils,
      vatFils: input.vatFils,
      startsOn: input.startsOn,
      months: input.months,
      payMonthly: !input.paidNow && input.payments.length === 0,
    })
    .execute()
  const payments = input.paidNow
    ? [{ date: today, amountFils: input.totalFils, number: null }]
    : input.payments
  let cheques: string[] = []
  if (payments.length) {
    const vat = allocate(
      input.vatFils,
      payments.map((p) => p.amountFils),
    )
    cheques = payments.map(() => ctx.newId())
    await ctx.tx
      .insertInto('ledger.cheque')
      .values(
        payments.map((p, i) => ({
          id: cheques[i] as string,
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
          transfer: input.paidNow,
        })),
      )
      .execute()
  }
  await ctx.audit('ledger.recurring_added', {
    entity: 'recurring',
    entityId: id,
    details: { name: input.name, totalFils: input.totalFils },
  })
  if (input.paidNow) await settleCheque(ctx, cheques[0] as string, 'clear', today)
  await recognise(ctx, today)
}

type Agreement = Selectable<DB['ledger.recurring']>

/** What the months booked so far have counted as cost. */
async function costed(ctx: Ctx, r: Agreement): Promise<{ months: Set<string>; fils: number }> {
  const { rows } = await sql<{ sourceKey: string; fils: number }>`
    select e.source_key, sum(l.debit_fils - l.credit_fils)::bigint as fils
      from ledger.entry e join ledger.line l on l.entry_id = e.id
     where e.source_type = 'recurring' and e.source_key like ${`${r.id}:%`} and l.account_id = ${r.accountId}
     group by e.source_key`.execute(ctx.tx)
  return {
    months: new Set(rows.map((row) => row.sourceKey.slice(r.id.length + 1))),
    fils: rows.reduce((s, row) => s + row.fils, 0),
  }
}

/**
 * What an agreement paid by cheque will have cost without the VAT claimed back: what each paid cheque really
 * claimed, and for the waiting ones what can be claimed today. The tax number can be added or removed while an
 * agreement runs, so the months still to come share whatever is left, and nothing stays behind as paid in advance.
 */
async function netByCheques(ctx: Ctx, r: Agreement): Promise<number> {
  const cheques = await ctx.tx
    .selectFrom('ledger.cheque')
    .select(['amountFils', 'vatFils', 'claimedVatFils', 'status'])
    .where('recurringId', '=', r.id)
    .where('status', '!=', 'cancelled')
    .execute()
  let net = 0
  for (const c of cheques) {
    const claimed =
      c.status === 'cleared' ? (c.claimedVatFils ?? c.vatFils) : await claimableVat(ctx, c.vatFils)
    net += c.amountFils - claimed
  }
  return net
}

/** Total still to be counted as cost. */
export async function leftToCost(ctx: Ctx, r: Agreement): Promise<number> {
  const net = r.payMonthly ? r.totalFils - (await claimableVat(ctx, r.vatFils)) : await netByCheques(ctx, r)
  return net - (await costed(ctx, r)).fils
}

/**
 * Books the share of every month that has begun: the cost, and for agreements paid monthly also the payment.
 * Runs daily; each month is booked once.
 */
export async function recognise(ctx: Ctx, today: string): Promise<void> {
  await depreciate(ctx, today)
  await ctx.lock('ledger.recurring')
  const ids = await accountIds(ctx)
  const rows = await ctx.tx.selectFrom('ledger.recurring').selectAll().execute()
  for (const r of rows) {
    const claimable = await claimableVat(ctx, r.vatFils)
    const costs = equal(r.totalFils - claimable, r.months)
    const vats = equal(claimable, r.months)
    const months = monthsOf(r.startsOn, r.months)
    const booked = await costed(ctx, r)
    const net = r.payMonthly ? 0 : await netByCheques(ctx, r)
    for (const [i, month] of months.entries()) {
      const range = monthRange(month)
      if (range.from > today || (r.stoppedOn && range.from > r.stoppedOn)) break
      if (booked.months.has(month)) continue
      // Paid by cheque: an even share of what no month has counted yet.
      const cost = r.payMonthly
        ? (costs[i] ?? 0)
        : (equal(net - booked.fils, months.length - booked.months.size)[0] ?? 0)
      booked.months.add(month)
      booked.fils += cost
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
          { accountId: ids.prepaid, fils: -cost },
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
    await trueUp(ctx, r, booked, today)
  }
}

/** After the last month, a change of the tax number can still leave a difference: it is booked as cost then. */
async function trueUp(
  ctx: Ctx,
  r: Agreement,
  booked: { months: Set<string>; fils: number },
  today: string,
): Promise<void> {
  if (r.payMonthly || r.stoppedOn || booked.months.size < r.months) return
  const ids = await accountIds(ctx)
  const net = await netByCheques(ctx, r)
  const { rows } = await sql<{ fils: number }>`
    select coalesce(sum(l.debit_fils - l.credit_fils), 0)::bigint as fils
      from ledger.entry e join ledger.line l on l.entry_id = e.id
     where e.source_type = 'recurring_true_up' and e.source_key like ${`${r.id}:%`} and l.account_id = ${r.accountId}`.execute(
    ctx.tx,
  )
  const gap = net - booked.fils - (rows[0]?.fils ?? 0)
  if (gap === 0) return
  await writeEntry(ctx, {
    sourceType: 'recurring_true_up',
    sourceKey: `${r.id}:${net}`,
    date: today,
    memoKey: 'recurring',
    memo: { name: r.name },
    branchId: r.branchId,
    lines: [
      { accountId: r.accountId, fils: gap },
      { accountId: ids.prepaid, fils: -gap },
    ],
  })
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
  const left = new Map<string, number>()
  for (const r of rows) left.set(r.id, r.stoppedOn ? 0 : await leftToCost(ctx, r))
  return rows
    .filter(
      (r) =>
        ctx.actor.everywhere.has('ledger.view') ||
        ctx.actor.kind === 'system' ||
        (r.branchId && ctx.actor.byBranch.get(r.branchId)?.has('ledger.view')),
    )
    .map((r) => {
      const endsOn = monthRange(addMonths(monthOf(r.startsOn), r.months - 1)).to
      const monthly = equal(r.totalFils, r.months)[0] ?? 0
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
        leftFils: left.get(r.id) ?? 0,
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
  const rows = await ctx.tx
    .selectFrom('ledger.cheque')
    .selectAll()
    .where('transfer', '=', false)
    .orderBy('date')
    .orderBy('id')
    .execute()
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
