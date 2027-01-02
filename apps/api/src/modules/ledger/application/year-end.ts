import type { FinancialYear } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid } from '../../../platform/errors.ts'
import { financialYear, type Range } from '../domain/periods.ts'
import { within } from './accounts.ts'
import { ledgerSettings } from './forecast.ts'
import { closePeriod, lockedThrough } from './journal.ts'
import { balances, today } from './reports.ts'

interface Step {
  step: 'closed' | 'reopened' | 'filed'
  stepNo: number
  lockId: string | null
}

const yearEndMonth = async (ctx: Ctx) => (await ledgerSettings(ctx)).yearEndMonth ?? 12

const lastStep = async (ctx: Ctx, yearEnd: string): Promise<Step | undefined> =>
  ctx.tx
    .selectFrom('ledger.yearStep')
    .select(['step', 'stepNo', 'lockId'])
    .where('yearEnd', '=', yearEnd)
    .orderBy('stepNo', 'desc')
    .limit(1)
    .executeTakeFirst() as Promise<Step | undefined>

const stateOf = (step: Step | undefined): FinancialYear['state'] =>
  step?.step === 'closed' ? 'closed' : step?.step === 'filed' ? 'filed' : 'open'

async function add(ctx: Ctx, yearEnd: string, step: Step['step'], lockId: string | null): Promise<void> {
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
    out.unshift({
      ...year,
      state: stateOf(await lastStep(ctx, year.to)),
      over: year.to < now,
      ...(await closingOf(ctx, year)),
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
  await add(ctx, yearEnd, 'closed', lockId)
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
  await add(ctx, yearEnd, 'filed', step.lockId)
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
