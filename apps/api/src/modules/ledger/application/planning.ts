import { type CorporateTax, CorporateTaxProfile, type ExportFormat } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { CORPORATE_TAX } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { corporateTax } from '../domain/corporate-tax.ts'
import { type ExportLine, exportCsv } from '../domain/export.ts'
import { financialYear, monthRange } from '../domain/periods.ts'
import { within } from './accounts.ts'
import { ledgerSettings } from './forecast.ts'
import { balances, profitNowFigures } from './reports.ts'

export async function corporateTaxPaper(ctx: Ctx, year: number, addBackFils: number): Promise<CorporateTax> {
  within(ctx, 'ledger.view', null)
  // The tax year is the company's financial year that ends in the asked calendar year.
  const month = String((await ledgerSettings(ctx)).yearEndMonth ?? 12).padStart(2, '0')
  const income = async (y: number) =>
    (await balances(ctx, financialYear(`${y}-${month}-01`, Number(month)))).filter(
      (b) => b.type === 'income' || b.type === 'expense',
    )
  const revenue = (list: Awaited<ReturnType<typeof income>>) =>
    list.filter((b) => b.type === 'income').reduce((s, b) => s + b.credit - b.debit, 0)
  const current = await income(year)
  let earlier = 0
  for (let y = 2023; y < year; y++) earlier = Math.max(earlier, revenue(await income(y)))
  const profile = await corporateTaxProfile(ctx)
  const paper = corporateTax({
    year,
    revenueFils: revenue(current),
    earlierRevenueFils: earlier,
    // Profit before corporate tax itself.
    profitFils: current.filter((b) => b.code !== '7100').reduce((s, b) => s + b.credit - b.debit, 0),
    addBackFils,
    freeZonePerson: profile.freeZonePerson === 'yes',
    taxGroup: profile.taxGroup === 'yes',
    qualifyingFils: profile.qualifying?.find((q) => q.year === year)?.profitFils ?? 0,
  })
  return { ...paper, profile }
}

const PROFILE_KEY = 'ledger.corporate_tax'

export const corporateTaxProfile = (ctx: Ctx): Promise<CorporateTaxProfile> =>
  ctx.setting(PROFILE_KEY, CorporateTaxProfile, {
    freeZonePerson: 'unasked',
    taxGroup: 'unasked',
    filedYears: [],
    qualifying: [],
  })

export async function saveCorporateTaxProfile(
  ctx: Ctx,
  input: CorporateTaxProfile,
): Promise<CorporateTaxProfile> {
  within(ctx, 'ledger.manage', null)
  const saved = { ...input, filedYears: [...new Set(input.filedYears)].sort() }
  await ctx.saveSetting(PROFILE_KEY, saved, null)
  await ctx.audit('ledger.corporate_tax_profile_saved', { details: saved })
  await ctx.live('ledger', { branchId: null })
  return saved
}

/**
 * Runs daily: the corporate tax return and payment are due nine months after the year. Said two months ahead, and
 * every month once late. The year is the calendar year, as on the working paper.
 */
export async function watchCorporateTax(ctx: Ctx): Promise<void> {
  const today = localDate(ctx.now)
  const year = Number(today.slice(0, 4)) - 1
  // The tax started with periods from June 2023: 2024 is the first calendar year.
  if (year < 2024 || (await corporateTaxProfile(ctx)).filedYears.includes(year)) return
  const end = new Date(Date.UTC(year, 12 + CORPORATE_TAX.filingMonths, 0)).toISOString().slice(0, 10)
  if (today < addDays(end, -60)) return
  const traded = (await balances(ctx, { from: `${year}-01-01`, to: `${year}-12-31` })).some(
    (b) => b.type === 'income' && b.credit !== b.debit,
  )
  if (!traded) return
  const late = today > end
  await ctx.notify({
    kind: 'ledger.corporate_tax_due',
    severity: late ? 'critical' : 'warning',
    params: { year, date: end },
    link: '/money/accounts',
    permission: 'ledger.manage',
    branchId: null,
    dedupeKey: `corporate-tax:${year}:${late ? today.slice(0, 7) : 'due'}`,
  })
}

const GROUPS = ['sales', 'food', 'staff', 'other'] as const

export async function budget(ctx: Ctx, month: string, branchId: string | undefined) {
  within(ctx, 'ledger.view', branchId)
  const actual = await profitNowFigures(ctx, { ...monthRange(month), branchId })
  const rows = await ctx.tx
    .selectFrom('ledger.budget')
    .select(['grp', 'amountFils'])
    .where('month', '=', month)
    .where((eb) => (branchId ? eb('branchId', '=', branchId) : eb('branchId', 'is', null)))
    .execute()
  const actuals = {
    sales: actual.salesFils,
    food: actual.foodFils,
    staff: actual.staffFils ?? 0,
    other: actual.otherFils ?? 0,
  }
  return GROUPS.map((group) => ({
    group,
    budgetFils: rows.find((r) => r.grp === group)?.amountFils ?? null,
    actualFils: actuals[group],
  }))
}

export async function saveBudget(
  ctx: Ctx,
  input: {
    month: string
    branchId: string | null
    rows: { group: (typeof GROUPS)[number]; amountFils: number | null }[]
  },
): Promise<void> {
  within(ctx, 'ledger.manage', input.branchId)
  for (const row of input.rows) {
    let remove = ctx.tx
      .deleteFrom('ledger.budget')
      .where('month', '=', input.month)
      .where('grp', '=', row.group)
    remove = input.branchId
      ? remove.where('branchId', '=', input.branchId)
      : remove.where('branchId', 'is', null)
    await remove.execute()
    if (row.amountFils === null) continue
    await ctx.tx
      .insertInto('ledger.budget')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: input.branchId,
        month: input.month,
        grp: row.group,
        amountFils: row.amountFils,
      })
      .execute()
  }
  await ctx.audit('ledger.budget_saved', { details: { month: input.month } })
}

export async function exportJournal(
  ctx: Ctx,
  query: { from: string; to: string; format: ExportFormat },
): Promise<{ fileName: string; content: string; entries: number }> {
  // Taking the journal away changes nothing: whoever may read every branch's books may do it.
  within(ctx, 'ledger.view', null)
  if (query.to < query.from) throw invalid('bad_period', 'The period ends before it starts')
  const rows = await ctx.tx
    .selectFrom('ledger.line as l')
    .innerJoin('ledger.entry as e', 'e.id', 'l.entryId')
    .innerJoin('ledger.account as a', 'a.id', 'l.accountId')
    .select([
      'e.id',
      'e.date',
      'e.memoKey',
      'e.memo',
      'e.note',
      'a.code',
      'a.name',
      'l.debitFils',
      'l.creditFils',
    ])
    .where('e.date', '>=', query.from)
    .where('e.date', '<=', query.to)
    .orderBy('e.date')
    .orderBy('e.id')
    .orderBy('l.position')
    .execute()
  const numbers = new Map<string, number>()
  const lines: ExportLine[] = rows.map((r) => {
    if (!numbers.has(r.id)) numbers.set(r.id, numbers.size + 1)
    const memo = Object.values(r.memo as Record<string, unknown>).join(' ')
    return {
      entry: `J${numbers.get(r.id)}`,
      date: r.date,
      code: r.code,
      account: r.name,
      description: [r.memoKey.replaceAll('_', ' '), memo, r.note].filter(Boolean).join(' - '),
      debitFils: r.debitFils,
      creditFils: r.creditFils,
    }
  })
  await ctx.audit('ledger.exported', { details: { ...query, entries: numbers.size } })
  return {
    fileName: `journal-${query.format}-${query.from}-${query.to}.csv`,
    content: exportCsv(query.format, lines),
    entries: numbers.size,
  }
}
