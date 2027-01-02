import type { FinancialYear } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, invalid } from '../../../platform/errors.ts'
import { runsCompanyWork } from '../../../platform/responsibility.ts'
import { listNames } from '../../identity/index.ts'
import { financialYear, type Range } from '../domain/periods.ts'
import { within } from './accounts.ts'
import { ledgerSettings } from './forecast.ts'
import { closePeriod, lockedThrough } from './journal.ts'
import { balances, today } from './reports.ts'

interface Step {
  step: 'closed' | 'reopened' | 'filed'
  stepNo: number
  lockId: string | null
  madeAt: string
  /** What the year came to, kept with its closing and its filing. */
  snapshot: Copy | null
}

type Copy = Pick<FinancialYear, 'resultFils' | 'closing'>

const yearEndMonth = async (ctx: Ctx) => (await ledgerSettings(ctx)).yearEndMonth ?? 12

const lastStep = async (ctx: Ctx, yearEnd: string): Promise<Step | undefined> =>
  ctx.tx
    .selectFrom('ledger.yearStep')
    .select(['step', 'stepNo', 'lockId', 'madeAt', 'snapshot'])
    .where('yearEnd', '=', yearEnd)
    .orderBy('stepNo', 'desc')
    .limit(1)
    .executeTakeFirst() as Promise<Step | undefined>

const stateOf = (step: Step | undefined): FinancialYear['state'] =>
  step?.step === 'closed' ? 'closed' : step?.step === 'filed' ? 'filed' : 'open'

async function add(
  ctx: Ctx,
  yearEnd: string,
  step: Step['step'],
  lockId: string | null,
  copy: Copy | null = null,
): Promise<void> {
  const before = await lastStep(ctx, yearEnd)
  await ctx.tx
    .insertInto('ledger.yearStep')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      yearEnd,
      stepNo: (before?.stepNo ?? 0) + 1,
      step,
      lockId,
      snapshot: copy ? json(copy) : null,
      madeAt: ctx.now.toISOString(),
      madeBy: ctx.actor.id,
    })
    .execute()
  await ctx.audit(`ledger.year_${step}`, { details: { yearEnd } })
  await ctx.live('ledger', { branchId: null })
}

/** The year named by its last day, which has to be one of the company's year ends. */
async function named(ctx: Ctx, yearEnd: string): Promise<Range> {
  const year = financialYear(yearEnd, await yearEndMonth(ctx))
  if (year.to !== yearEnd) throw invalid('not_year_end', 'Your financial year does not end on this day')
  return year
}

/** What closing the year moves: every income and cost account back to nothing, into the earlier years' profit. */
async function closingOf(ctx: Ctx, year: Range) {
  const results = (await balances(ctx, year)).filter((b) => b.type === 'income' || b.type === 'expense')
  return {
    resultFils: results.reduce((s, b) => s + b.credit - b.debit, 0),
    closing: results
      .filter((b) => b.debit !== b.credit)
      .map((b) => ({
        code: b.code,
        name: b.name,
        nameAr: b.nameAr,
        debitFils: Math.max(b.credit - b.debit, 0),
        creditFils: Math.max(b.debit - b.credit, 0),
      })),
  }
}

/**
 * What was written into a closed year after it was closed: posted later, or arrived later from a venue's server.
 */
async function changesSince(ctx: Ctx, year: Range, closedAt: string): Promise<FinancialYear['changes']> {
  const { rows } = await sql<{
    date: string
    memoKey: string
    memo: Record<string, string | number>
    note: string | null
    totalFils: number
    postedBy: string | null
    postedAt: string
  }>`
    select e.date::text as date, e.memo_key, e.memo, e.note, e.posted_by, e.posted_at,
           (select sum(l.debit_fils) from ledger.line l where l.entry_id = e.id)::bigint as total_fils
      from ledger.entry e
     where e.date between ${year.from}::date and ${year.to}::date
       and (e.posted_at > ${closedAt}::timestamptz
            or exists (select 1 from ledger.year_late y where y.entry_id = e.id))
     order by e.posted_at, e.id`.execute(ctx.tx)
  const names = new Map((await listNames(ctx)).map((p) => [p.id, p.name]))
  return rows.map(({ postedBy, postedAt, ...r }) => ({
    ...r,
    // Nobody in particular: the system itself, or a server in a venue.
    by: (postedBy && names.get(postedBy)) || null,
    postedAt: new Date(postedAt).toISOString(),
  }))
}

/** Entries of a venue's server that reached the cloud into a year closed without them. */
export async function noteLateArrivals(ctx: Ctx, table: string, ids: string[]): Promise<void> {
  if (table !== 'ledger.entry' || !(await runsCompanyWork(ctx))) return
  const arrived = await ctx.tx
    .selectFrom('ledger.entry')
    .select(['id', 'date'])
    .where('id', 'in', ids)
    .execute()
  const month = await yearEndMonth(ctx)
  for (const entry of arrived) {
    const state = stateOf(await lastStep(ctx, financialYear(entry.date, month).to))
    if (state === 'open') continue
    await ctx.tx
      .insertInto('ledger.yearLate')
      .values({ id: ctx.newId(), companyId: ctx.companyId, entryId: entry.id })
      .onConflict((c) => c.doNothing())
      .execute()
  }
}

/** Every financial year the books hold, the latest first. */
export async function years(ctx: Ctx): Promise<FinancialYear[]> {
  within(ctx, 'ledger.view', null)
  const first = await ctx.tx
    .selectFrom('ledger.entry')
    .select((eb) => eb.fn.min<string>('date').as('date'))
    .executeTakeFirst()
  if (!first?.date) return []
  const month = await yearEndMonth(ctx)
  const now = await today(ctx)
  const out: FinancialYear[] = []
  let year = financialYear(first.date, month)
  while (year.from <= now) {
    const step = await lastStep(ctx, year.to)
    const state = stateOf(step)
    const live = await closingOf(ctx, year)
    // A closed year shows what it was closed or filed with. What it comes to today stands beside it.
    const kept = state === 'open' ? live : (step?.snapshot ?? live)
    // Filing keeps the first closing as the moment from which changes count.
    const closed =
      state === 'open'
        ? null
        : await ctx.tx
            .selectFrom('ledger.yearStep')
            .select('madeAt')
            .where('yearEnd', '=', year.to)
            .where('step', '=', 'closed')
            .orderBy('stepNo', 'desc')
            .limit(1)
            .executeTakeFirst()
    out.unshift({
      ...year,
      state,
      over: year.to < now,
      ...kept,
      nowResultFils: live.resultFils,
      changes: closed ? await changesSince(ctx, year, new Date(closed.madeAt).toISOString()) : [],
    })
    year = financialYear(addDays(year.to, 1), month)
  }
  return out
}

export async function closeYear(ctx: Ctx, yearEnd: string): Promise<void> {
  within(ctx, 'ledger.manage', null)
  await ctx.lock('ledger.year')
  await named(ctx, yearEnd)
  const now = await today(ctx)
  if (yearEnd >= now) throw invalid('period_open', 'Only days that are over can be closed')
  const state = stateOf(await lastStep(ctx, yearEnd))
  if (state !== 'open') throw conflict('already_closed', 'These days are already closed')
  const closed = await lockedThrough(ctx)
  let lockId: string | null = null
  // Where the months were closed already there is nothing more to close, and reopening leaves them closed.
  if (!closed || closed < yearEnd) {
    await closePeriod(ctx, yearEnd, now)
    const made = await ctx.tx
      .selectFrom('ledger.periodLock')
      .select('id')
      .where('through', '=', yearEnd)
      .orderBy('lockedAt', 'desc')
      .limit(1)
      .executeTakeFirstOrThrow()
    lockId = made.id
  }
  await add(ctx, yearEnd, 'closed', lockId, await closingOf(ctx, await named(ctx, yearEnd)))
}

/** Takes a closing back, as long as nothing has been filed with it. */
export async function reopenYear(ctx: Ctx, yearEnd: string): Promise<void> {
  within(ctx, 'ledger.manage', null)
  await ctx.lock('ledger.year')
  const step = await lastStep(ctx, yearEnd)
  if (step?.step === 'filed') throw conflict('year_filed', 'This year was filed and stays closed')
  if (step?.step !== 'closed') throw conflict('year_open', 'This year is not closed')
  await add(ctx, yearEnd, 'reopened', step.lockId)
}

/** The accounts of the year went to the tax office: from now on the year does not change. */
export async function fileYear(ctx: Ctx, yearEnd: string): Promise<void> {
  within(ctx, 'ledger.manage', null)
  await ctx.lock('ledger.year')
  const step = await lastStep(ctx, yearEnd)
  if (step?.step !== 'closed') throw conflict('year_open', 'Close the year first')
  // What goes to the tax office is the year as it stands when it is filed.
  await add(ctx, yearEnd, 'filed', step.lockId, await closingOf(ctx, await named(ctx, yearEnd)))
}

/**
 * Whether a correction dated in a closed year may be written: someone with the right, and a year that is not filed.
 * False where no closed year holds the date, so that the usual rules apply.
 */
export async function mayAdjust(ctx: Ctx, date: string): Promise<boolean> {
  const year = financialYear(date, await yearEndMonth(ctx))
  const state = stateOf(await lastStep(ctx, year.to))
  if (state === 'open') return false
  within(ctx, 'ledger.adjust_closed', null)
  if (state === 'filed') throw conflict('year_filed', 'This year was filed and stays closed')
  return true
}

export const retainedAccount = async (ctx: Ctx) =>
  ctx.tx
    .selectFrom('ledger.account')
    .select(['id', 'code', 'name', 'nameAr'])
    .where(sql<boolean>`key = 'retained'`)
    .executeTakeFirstOrThrow()
