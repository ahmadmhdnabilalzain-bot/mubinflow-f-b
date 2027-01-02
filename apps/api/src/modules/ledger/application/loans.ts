import { type Loan, LoanInput } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { loanSchedule } from '../domain/schedules.ts'
import { accountIds, within } from './accounts.ts'
import { writeEntry } from './journal.ts'

export async function listLoans(ctx: Ctx): Promise<Loan[]> {
  within(ctx, 'ledger.view', null)
  const loans = await ctx.tx.selectFrom('ledger.loan').selectAll().orderBy('takenOn', 'desc').execute()
  const instalments = await ctx.tx.selectFrom('ledger.instalment').selectAll().orderBy('number').execute()
  return loans.map((l) => {
    const own = instalments.filter((i) => i.loanId === l.id)
    return {
      id: l.id,
      lender: l.lender,
      takenOn: l.takenOn,
      principalFils: l.principalFils,
      rateBp: l.rateBp,
      note: l.note,
      owedFils: own.filter((i) => !i.paidOn).reduce((s, i) => s + i.principalFils, 0),
      instalments: own.map((i) => ({
        id: i.id,
        number: i.number,
        dueDate: i.dueDate,
        principalFils: i.principalFils,
        interestFils: i.interestFils,
        paidOn: i.paidOn,
      })),
    }
  })
}

export async function addLoan(ctx: Ctx, input: z.input<typeof LoanInput>): Promise<void> {
  within(ctx, 'ledger.pay_suppliers', null)
  const loan = LoanInput.parse(input)
  if (loan.takenOn > localDate(ctx.now)) throw invalid('future_date', 'The date is in the future')
  if (loan.firstDue < loan.takenOn) {
    throw invalid('due_before_taken', 'The first payment is before the loan was taken')
  }
  const id = ctx.newId()
  await ctx.tx
    .insertInto('ledger.loan')
    .values({
      id,
      companyId: ctx.companyId,
      lender: loan.lender,
      takenOn: loan.takenOn,
      principalFils: loan.principalFils,
      rateBp: loan.rateBp,
      months: loan.months,
      firstDue: loan.firstDue,
      method: loan.method,
      note: loan.note ?? null,
    })
    .execute()
  await ctx.tx
    .insertInto('ledger.instalment')
    .values(loanSchedule(loan).map((i) => ({ ...i, id: ctx.newId(), companyId: ctx.companyId, loanId: id })))
    .execute()
  const ids = await accountIds(ctx)
  await writeEntry(
    ctx,
    {
      sourceType: 'loan',
      sourceKey: id,
      // A loan that was running already enters the books today, not on the day it was taken.
      date: loan.receivedInBank ? loan.takenOn : localDate(ctx.now),
      memoKey: loan.receivedInBank ? 'loan_received' : 'loan_opening',
      memo: { lender: loan.lender },
      branchId: null,
      lines: [
        { accountId: loan.receivedInBank ? ids.bank : ids.opening, fils: loan.principalFils },
        { accountId: ids.loans, fils: -loan.principalFils, partyId: id },
      ],
    },
    true,
  )
  await ctx.audit('ledger.loan_added', {
    entity: 'loan',
    entityId: id,
    details: { lender: loan.lender, principalFils: loan.principalFils },
  })
}

/** Money has left the bank, or it has not. */
function notAhead(ctx: Ctx, date: string): void {
  if (date > localDate(ctx.now)) throw invalid('future_date', 'The date is in the future')
}

async function lockedLoan(ctx: Ctx, id: string) {
  const loan = await ctx.tx
    .selectFrom('ledger.loan')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (!loan) throw notFound('Loan')
  return loan
}

/** Books money leaving the bank towards a loan. */
async function repay(
  ctx: Ctx,
  loan: { id: string; lender: string },
  part: { key: string; date: string; principalFils: number; interestFils: number },
): Promise<string> {
  const ids = await accountIds(ctx)
  const entryId = await writeEntry(
    ctx,
    {
      sourceType: 'loan_payment',
      sourceKey: part.key,
      date: part.date,
      memoKey: 'loan_paid',
      memo: { lender: loan.lender },
      branchId: null,
      lines: [
        { accountId: ids.loans, fils: part.principalFils, partyId: loan.id },
        { accountId: ids.interest, fils: part.interestFils },
        { accountId: ids.bank, fils: -(part.principalFils + part.interestFils) },
      ],
    },
    true,
  )
  if (!entryId) throw conflict('already_paid', 'This is already paid')
  return entryId
}

export async function payInstalment(
  ctx: Ctx,
  id: string,
  input: { date: string; interestFils?: number | undefined },
): Promise<void> {
  within(ctx, 'ledger.pay_suppliers', null)
  notAhead(ctx, input.date)
  const found = await ctx.tx
    .selectFrom('ledger.instalment')
    .select('loanId')
    .where('id', '=', id)
    .executeTakeFirst()
  if (!found) throw notFound('Instalment')
  const loan = await lockedLoan(ctx, found.loanId)
  const open = await ctx.tx
    .selectFrom('ledger.instalment')
    .selectAll()
    .where('loanId', '=', loan.id)
    .where('paidOn', 'is', null)
    .orderBy('number')
    .execute()
  const due = open[0]
  if (!open.some((i) => i.id === id)) throw conflict('already_paid', 'This is already paid')
  if (due?.id !== id) throw invalid('pay_in_order', 'Pay the earlier instalment first')
  const interestFils = input.interestFils ?? due.interestFils
  const entryId = await repay(ctx, loan, {
    key: id,
    date: input.date,
    principalFils: due.principalFils,
    interestFils,
  })
  await ctx.tx
    .updateTable('ledger.instalment')
    .set({ paidOn: input.date, interestFils, entryId })
    .where('id', '=', id)
    .execute()
  await ctx.audit('ledger.loan_paid', {
    entity: 'loan',
    entityId: loan.id,
    details: { lender: loan.lender, amountFils: due.principalFils + interestFils },
  })
}

/** Everything still owed, at once. The bank's fee for ending early counts as interest. */
export async function settleLoan(ctx: Ctx, id: string, input: { date: string; feeFils: number }) {
  within(ctx, 'ledger.pay_suppliers', null)
  notAhead(ctx, input.date)
  const loan = await lockedLoan(ctx, id)
  const open = await ctx.tx
    .selectFrom('ledger.instalment')
    .selectAll()
    .where('loanId', '=', id)
    .where('paidOn', 'is', null)
    .execute()
  if (open.length === 0) throw conflict('already_paid', 'This is already paid')
  const principalFils = open.reduce((s, i) => s + i.principalFils, 0)
  const entryId = await repay(ctx, loan, {
    key: `${id}:settled`,
    date: input.date,
    principalFils,
    interestFils: input.feeFils,
  })
  // The plan stays as it was agreed; each open instalment is marked as covered by this payment.
  await ctx.tx
    .updateTable('ledger.instalment')
    .set({ paidOn: input.date, interestFils: 0, entryId })
    .where('loanId', '=', id)
    .where('paidOn', 'is', null)
    .execute()
  await ctx.audit('ledger.loan_settled', {
    entity: 'loan',
    entityId: id,
    details: { lender: loan.lender, amountFils: principalFils + input.feeFils },
  })
}
