/**
 * The report shelf: the register of contracts/compliance/report-shelf, cut down to what applies to this branch and this
 * person, each with its period. Nothing is sent from here.
 */
import { REPORT_SHELF, type ReportMark, type ShelfReport, type ShelfRow } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { FEE_RULES, inForce, VAT_RETURN, WAGE_DUE_RULES } from '@mubinflow/uae-rules'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { forbidden, invalid, notFound } from '../../../platform/errors.ts'
import { getBranch, listLegalEntities } from '../../identity/index.ts'
import { ledgerSettings } from '../../ledger/index.ts'
import { listVatReturns, vatPeriod } from '../../tax/index.ts'
import { monthDue, yearDue } from '../domain/report-shelf.ts'

type Permission = Parameters<Ctx['can']>[0]
type Timed = { period: string | null; dueOn: string | null; done?: boolean }

/** What sets a branch apart: which reports are about it at all. */
async function facts(ctx: Ctx) {
  const branch = await getBranch(ctx)
  const day = localDate(ctx.now)
  const fee = inForce(
    FEE_RULES.filter((r) => r.emirate === branch.emirate && !r.zone),
    day,
  )
  return {
    branch,
    day,
    fee,
    alcohol: branch.alcoholLicensed,
    shisha: branch.shishaLicensed,
    vat: (await listLegalEntities(ctx)).some((e) => !!e.trn),
  }
}
type Facts = Awaited<ReturnType<typeof facts>>

const applies = (report: ShelfReport, f: Facts) =>
  report.needs === undefined ||
  { alcohol: f.alcohol, shisha: f.shisha, fee: !!f.fee, vat: f.vat }[report.needs]

async function timing(ctx: Ctx, report: ShelfReport, f: Facts): Promise<Timed> {
  switch (report.when) {
    case 'asked':
      return { period: null, dueOn: null }
    case 'fee':
      return monthDue(f.day, f.fee?.fileByDay ?? null)
    case 'wages':
      return monthDue(f.day, inForce(WAGE_DUE_RULES, f.day)?.dueDay ?? null)
    case 'corporate_tax':
      return yearDue(f.day, (await ledgerSettings(ctx)).yearEndMonth ?? 12)
    case 'vat': {
      const { from, to } = await vatPeriod(ctx)
      const filed = (await listVatReturns(ctx)).some((r) => r.to === to)
      return { period: `${from}/${to}`, dueOn: addDays(to, VAT_RETURN.dueDays), done: filed }
    }
  }
}

/** The latest tick of each report and period, for this branch or for the whole company. */
async function marks(ctx: Ctx) {
  const rows = await ctx.tx
    .selectFrom('compliance.reportMark')
    .select(['reportKey', 'period', 'done', 'markedByName'])
    .where((eb) => eb.or([eb('branchId', '=', ctx.branch), eb('branchId', 'is', null)]))
    .orderBy('turn')
    .orderBy('markedAt')
    .execute()
  return new Map(rows.map((r) => [`${r.reportKey} ${r.period}`, r]))
}

/** Ticked by hand. A VAT return is done when it is filed, and what is only shown on asking has nothing to tick. */
const ticked = (report: ShelfReport) => report.when !== 'asked' && report.when !== 'vat'

export async function reportShelf(ctx: Ctx): Promise<ShelfRow[]> {
  const f = await facts(ctx)
  const done = await marks(ctx)
  const rows: ShelfRow[] = []
  for (const report of REPORT_SHELF as readonly ShelfReport[]) {
    if (!ctx.can(report.permission as Permission) || !applies(report, f)) continue
    const when = await timing(ctx, report, f)
    const mark = when.period ? done.get(`${report.key} ${when.period}`) : undefined
    const isDone = when.done ?? mark?.done ?? false
    rows.push({
      key: report.key,
      group: report.group,
      page: report.page,
      goes: report.goes,
      period: when.period,
      dueOn: when.dueOn,
      status: !when.period
        ? 'when_asked'
        : isDone
          ? 'done'
          : !when.dueOn
            ? 'no_date'
            : when.dueOn < f.day
              ? 'late'
              : 'due',
      canMark: ticked(report),
      doneByName: isDone ? (mark?.markedByName ?? null) : null,
    })
  }
  return rows
}

export async function markReport(ctx: Ctx, key: string, input: z.output<typeof ReportMark>) {
  const report = (REPORT_SHELF as readonly ShelfReport[]).find((r) => r.key === key)
  if (!report) throw notFound('Report')
  if (!ctx.can(report.permission as Permission)) throw forbidden(report.permission as Permission)
  if (!ticked(report)) throw invalid('report_not_ticked', 'This report is not ticked by hand')
  await ctx.lock(`compliance.report_mark:${key}:${input.period}`)
  const before = await ctx.tx
    .selectFrom('compliance.reportMark')
    .select(({ fn }) => fn.max('turn').as('turn'))
    .where('reportKey', '=', key)
    .where('period', '=', input.period)
    .executeTakeFirst()
  await ctx.tx
    .insertInto('compliance.reportMark')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      // Wages and corporate tax are the company's; a fee statement is one branch's.
      branchId: report.when === 'fee' ? ctx.branch : null,
      reportKey: key,
      period: input.period,
      done: input.done,
      turn: (before?.turn ?? 0) + 1,
      markedByName: ctx.actor.name,
      markedAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('compliance.report_marked', { details: { key, period: input.period, done: input.done } })
  await ctx.live('compliance', { branchId: null })
  return { ok: true as const }
}
