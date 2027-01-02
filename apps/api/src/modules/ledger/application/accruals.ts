import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { addMonths, monthRange } from '../domain/periods.ts'
import { accountIds, within } from './accounts.ts'
import { reverse, writeEntry } from './journal.ts'

/** Held while a month is answered or taken back, so that two sendings of one answer become one. */
const LOCK = 'ledger.accruals'

/** Every answer given for a month, and whether it still counts. */
export async function answersOf(ctx: Ctx, month: string) {
  const rows = await ctx.tx
    .selectFrom('ledger.accrualAnswer as a')
    .leftJoin('ledger.accrualTakenBack as t', 't.answerId', 'a.id')
    .select(['a.id', 'a.fils', 'a.branchId', 't.id as takenBackId'])
    .where('a.month', '=', month)
    .execute()
  return rows.map(({ takenBackId, ...a }) => ({ ...a, counts: takenBackId === null }))
}

/**
 * What a month used and no bill has said yet, such as rent or electricity. Each cost is booked on the month's last
 * day as owed, and taken back on the first of the next month, where the bill is recorded when it comes. No VAT is
 * claimed: there is no tax invoice yet. No items at all is the answer "nothing". A branch answers a month once: a
 * second sending books nothing and returns the first.
 */
export async function answerAccruals(
  ctx: Ctx,
  input: {
    month: string
    branchId: string | null
    items: { accountId: string; amountFils: number; note: string }[]
  },
): Promise<{ id: string; fils: number }> {
  within(ctx, 'ledger.manage', input.branchId)
  await ctx.lock(LOCK)
  const before = await answersOf(ctx, input.month)
  const here = before.filter((x) => x.branchId === input.branchId)
  const first = here.find((x) => x.counts)
  if (first) return { id: first.id, fils: first.fils }
  const { to } = monthRange(input.month)
  const next = monthRange(addMonths(input.month, 1)).from
  const ids = await accountIds(ctx)
  for (const item of input.items) {
    const account = await ctx.tx
      .selectFrom('ledger.account')
      .select('type')
      .where('id', '=', item.accountId)
      .executeTakeFirst()
    if (!account) throw notFound('Account')
    if (account.type !== 'expense') throw invalid('not_a_cost', 'Choose an account of costs')
    const entryId = await writeEntry(
      ctx,
      {
        sourceType: 'manual',
        sourceKey: ctx.newId(),
        date: to,
        memoKey: 'accrual',
        note: item.note,
        branchId: input.branchId,
        lines: [
          { accountId: item.accountId, fils: item.amountFils },
          { accountId: ids.accruals, fils: -item.amountFils },
        ],
      },
      true,
    )
    await reverse(ctx, entryId as string, next)
  }
  const answer = { id: ctx.newId(), fils: input.items.reduce((s, i) => s + i.amountFils, 0) }
  await ctx.tx
    .insertInto('ledger.accrualAnswer')
    .values({
      ...answer,
      companyId: ctx.companyId,
      month: input.month,
      branchId: input.branchId,
      turn: here.length,
      answeredBy: ctx.actor.id,
      answeredAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('ledger.accruals_answered', { details: { month: input.month, fils: answer.fils } })
  await ctx.live('ledger', { branchId: null })
  return answer
}

/**
 * Takes a month's answers back in full: every cost booked for it stands at nothing again, on the month's last day and
 * on the first of the next, and the question is open again. Both entries of each stay in the journal.
 */
export async function takeBackAccruals(ctx: Ctx, month: string): Promise<void> {
  within(ctx, 'ledger.manage', null)
  await ctx.lock(LOCK)
  const { to } = monthRange(month)
  const next = monthRange(addMonths(month, 1)).from
  // Found in the journal itself, so that what was booked twice before is taken back too.
  const { rows: booked } = await sql<{ id: string; reversalId: string; branchId: string | null }>`
    select e.id, r.id as reversal_id, e.branch_id
      from ledger.entry e join ledger.entry r on r.reverses_id = e.id
     where e.memo_key = 'accrual' and e.date = ${to}::date
       and not exists (select 1 from ledger.entry back where back.reverses_id = r.id)
     order by e.id`.execute(ctx.tx)
  for (const entry of booked) {
    // The first of the next month: what was taken out there is put back.
    await reverse(ctx, entry.reversalId, next)
    // The month's last day: the cost itself. It has its reversal already, so this one is written beside it.
    const lines = await ctx.tx
      .selectFrom('ledger.line')
      .selectAll()
      .where('entryId', '=', entry.id)
      .orderBy('position')
      .execute()
    await writeEntry(
      ctx,
      {
        sourceType: 'accrual_back',
        sourceKey: entry.id,
        stableAs: `accrual_back:${entry.id}`,
        date: to,
        memoKey: 'accrual_back',
        branchId: entry.branchId,
        lines: lines.map((l) => ({
          accountId: l.accountId,
          fils: l.creditFils - l.debitFils,
          branchId: l.forBranchId,
        })),
      },
      true,
    )
  }
  for (const answer of (await answersOf(ctx, month)).filter((a) => a.counts)) {
    await ctx.tx
      .insertInto('ledger.accrualTakenBack')
      .values({ id: ctx.newId(), companyId: ctx.companyId, answerId: answer.id })
      .execute()
  }
  await ctx.audit('ledger.accruals_taken_back', { details: { month, entries: booked.length } })
  await ctx.live('ledger', { branchId: null })
}
