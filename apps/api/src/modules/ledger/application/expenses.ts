import type { Expense, ExpenseInput } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { protectFile } from '../../../platform/files.ts'
import { followsCloud, runsThisBranch } from '../../../platform/responsibility.ts'
import { accountIds, listAccounts, within } from './accounts.ts'
import { reverse, writeEntry } from './journal.ts'
import { claimableVat } from './vat.ts'

/** A venue server writes the books of its own branch only: the cloud would set anything else aside. */
async function ownBranchOnly(ctx: Ctx, branchId: string | null): Promise<void> {
  if (!branchId || !(await followsCloud(ctx.services, ctx.tx))) return
  if (!(await runsThisBranch(ctx.inBranch(branchId)))) {
    throw invalid('expense_other_branch', 'Record costs of another branch in the cloud')
  }
}

export async function listExpenses(
  ctx: Ctx,
  query: { from?: string | undefined; to?: string | undefined; branchId?: string | undefined },
): Promise<Expense[]> {
  within(ctx, 'ledger.record_expenses', query.branchId)
  let select = ctx.tx
    .selectFrom('ledger.expense as x')
    .innerJoin('ledger.account as a', 'a.id', 'x.accountId')
    .selectAll('x')
    .select(['a.name as accountName', 'a.nameAr as accountNameAr'])
    .orderBy('x.date', 'desc')
    .orderBy('x.id', 'desc')
    .limit(500)
  if (query.from) select = select.where('x.date', '>=', query.from)
  if (query.to) select = select.where('x.date', '<=', query.to)
  if (query.branchId) select = select.where('x.branchId', '=', query.branchId)
  const rows = await select.execute()
  const matched = new Set(
    (
      await bankLinesOf(
        ctx,
        rows.map((r) => r.entryId),
      )
    ).map((m) => m.entryId),
  )
  return rows.map((r) => ({
    bankMatched: matched.has(r.entryId),
    id: r.id,
    date: r.date,
    accountId: r.accountId,
    accountName: r.accountName,
    accountNameAr: r.accountNameAr,
    grossFils: r.grossFils,
    vatFils: r.vatFils,
    paidFrom: r.paidFrom,
    supplierName: r.supplierName,
    note: r.note,
    fileId: r.fileId,
    branchId: r.branchId,
    cancelled: r.cancelled,
  }))
}

export async function addExpense(ctx: Ctx, input: ExpenseInput): Promise<Expense> {
  within(ctx, 'ledger.record_expenses', input.branchId)
  // Money of the owner is the company's business, whichever branch the cost was in.
  if (input.paidFrom === 'owner_capital') within(ctx, 'ledger.record_expenses', null)
  await ownBranchOnly(ctx, input.branchId)
  const account = (await listAccounts(ctx)).find((a) => a.id === input.accountId)
  if (!account) throw notFound('Account')
  if (account.type !== 'expense' && account.key !== 'equipment') {
    throw invalid('not_expense', 'Choose a kind of cost')
  }
  // A photo of a bill is nobody else's business.
  if (input.fileId) await protectFile(ctx, input.fileId, 'ledger.record_expenses')
  const ids = await accountIds(ctx)
  const id = ctx.newId()
  const vatFils = await claimableVat(ctx, input.vatFils)
  const netFils = input.grossFils - vatFils
  const entryId = await writeEntry(
    ctx,
    {
      sourceType: 'expense',
      sourceKey: id,
      date: input.date,
      memoKey: 'expense',
      memo: input.supplierName ? { supplier: input.supplierName } : {},
      note: input.note ?? null,
      branchId: input.branchId,
      lines: [
        { accountId: account.id, fils: netFils },
        { accountId: ids.vat_input, fils: vatFils },
        { accountId: ids[input.paidFrom], fils: -input.grossFils },
      ],
    },
    true,
  )
  await ctx.tx
    .insertInto('ledger.expense')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: input.branchId,
      date: input.date,
      accountId: account.id,
      grossFils: input.grossFils,
      vatFils,
      paidFrom: input.paidFrom,
      supplierName: input.supplierName ?? null,
      note: input.note ?? null,
      fileId: input.fileId ?? null,
      entryId: entryId as string,
    })
    .execute()
  await ctx.emit('ledger.expense_recorded', {
    sourceId: id,
    date: input.date,
    description: account.name,
    supplierName: input.supplierName ?? null,
    netFils,
    vatFils,
    paidInCashFils: input.paidFrom === 'bank' || input.paidFrom === 'owner_capital' ? 0 : input.grossFils,
  })
  await ctx.audit('ledger.expense_added', {
    entity: 'expense',
    entityId: id,
    details: { account: account.name, grossFils: input.grossFils, paidFrom: input.paidFrom },
  })
  return {
    id,
    date: input.date,
    accountId: account.id,
    accountName: account.name,
    accountNameAr: account.nameAr,
    grossFils: input.grossFils,
    vatFils,
    paidFrom: input.paidFrom,
    supplierName: input.supplierName ?? null,
    note: input.note ?? null,
    fileId: input.fileId ?? null,
    branchId: input.branchId,
    cancelled: false,
    bankMatched: false,
  }
}

/** A wrong expense stays on record and is undone by the opposite entry. */
export async function cancelExpense(ctx: Ctx, id: string, today: string, unmatch = false): Promise<void> {
  const expense = await ctx.tx
    .selectFrom('ledger.expense')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (!expense) throw notFound('Expense')
  within(ctx, 'ledger.record_expenses', expense.branchId)
  await ownBranchOnly(ctx, expense.branchId)
  if (expense.cancelled) throw conflict('already_cancelled', 'This expense is already cancelled')
  const matched = await bankLinesOf(ctx, [expense.entryId])
  if (matched.length > 0) {
    if (!unmatch) {
      throw conflict('expense_matched', 'This expense is matched to the bank statement')
    }
    await ctx.tx
      .updateTable('ledger.bankLine')
      .set({ matchedLineId: null })
      .where(
        'id',
        'in',
        matched.map((m) => m.bankLineId),
      )
      .execute()
  }
  const reversal = await reverse(ctx, expense.entryId, today)
  await ctx.tx.updateTable('ledger.expense').set({ cancelled: true }).where('id', '=', id).execute()
  await ctx.emit('ledger.expense_recorded', {
    // The same from every server, so the VAT is given back once.
    sourceId: reversal,
    cancelsSourceId: id,
    date: today,
    description: 'Cancelled expense',
    supplierName: expense.supplierName,
    netFils: -(expense.grossFils - expense.vatFils),
    vatFils: -expense.vatFils,
    paidInCashFils: 0,
  })
  await ctx.audit('ledger.expense_cancelled', { entity: 'expense', entityId: id })
}

/** Expenses that claim VAT and have no picture of the tax invoice behind them. */
export async function claimsWithoutPaper(
  ctx: Ctx,
  from: string,
): Promise<{ count: number; vatFils: number }> {
  const row = await ctx.tx
    .selectFrom('ledger.expense')
    .select((eb) => [eb.fn.countAll<number>().as('n'), eb.fn.sum<string>('vatFils').as('fils')])
    .where('date', '>=', from)
    .where('vatFils', '>', 0)
    .where('fileId', 'is', null)
    .where('cancelled', '=', false)
    .executeTakeFirstOrThrow()
  return { count: Number(row.n), vatFils: Number(row.fils ?? 0) }
}

/** The statement lines matched to any of these entries. */
async function bankLinesOf(ctx: Ctx, entryIds: readonly string[]) {
  if (entryIds.length === 0) return []
  return ctx.tx
    .selectFrom('ledger.bankLine as b')
    .innerJoin('ledger.line as l', 'l.id', 'b.matchedLineId')
    .select(['b.id as bankLineId', 'l.entryId'])
    .where('l.entryId', 'in', [...entryIds])
    .execute()
}
