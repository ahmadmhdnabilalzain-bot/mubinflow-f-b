import type { ReportKind, ReportSchedule, ReportScheduleInput } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { can, SYSTEM_ACTOR } from '../../../platform/actor.ts'
import { Ctx } from '../../../platform/context.ts'
import { AppError, invalid, notFound } from '../../../platform/errors.ts'
import { protectFile, saveFile } from '../../../platform/files.ts'
import { permissionsOfUser } from '../../../platform/session.ts'
import { getBranch, listNames } from '../../identity/index.ts'
import { lastWholePeriod } from '../domain/schedule.ts'
import { reportSheet } from '../infrastructure/report-sheet.ts'
import { reach } from './reach.ts'
import { report } from './reports.ts'
import { tradingDay } from './signals.ts'

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export async function listSchedules(ctx: Ctx): Promise<ReportSchedule[]> {
  const rows = await ctx.tx.selectFrom('insights.reportSchedule').selectAll().orderBy('createdAt').execute()
  return rows.map((r) => ({
    id: r.id,
    report: r.report as ReportKind,
    branchId: r.forBranchId,
    compare: r.compare as ReportSchedule['compare'],
    every: r.every as ReportSchedule['every'],
    userIds: r.userIds,
  }))
}

/** Who may receive a report: somebody who could open it on the screen. */
export async function recipientsFor(ctx: Ctx) {
  const people = (await listNames(ctx)).filter((p) => p.active)
  const allowed = []
  for (const person of people) {
    const actor = { ...SYSTEM_ACTOR, kind: 'user' as const, ...(await permissionsOfUser(ctx.tx, person.id)) }
    if (can(actor, 'insights.view')) allowed.push({ id: person.id, name: person.name, nameAr: person.nameAr })
  }
  return allowed
}

export async function saveSchedule(ctx: Ctx, id: string, input: ReportScheduleInput): Promise<void> {
  if (input.branchId) await getBranch(ctx, input.branchId)
  const allowed = new Set((await recipientsFor(ctx)).map((p) => p.id))
  if (!input.userIds.every((userId) => allowed.has(userId))) {
    throw invalid('recipient_not_allowed', 'Choose people who may see reports')
  }
  const values = {
    report: input.report,
    forBranchId: input.branchId,
    compare: input.compare,
    every: input.every,
    userIds: input.userIds,
  }
  await ctx.tx
    .insertInto('insights.reportSchedule')
    .values({ id, companyId: ctx.companyId, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  await ctx.audit('insights.schedule_saved', { details: { report: input.report, every: input.every } })
}

export async function removeSchedule(ctx: Ctx, id: string): Promise<void> {
  const row = await ctx.tx
    .deleteFrom('insights.reportSchedule')
    .where('id', '=', id)
    .returning('report')
    .executeTakeFirst()
  if (!row) throw notFound('Schedule')
  await ctx.audit('insights.schedule_removed', { details: { report: row.report } })
}

/**
 * Sends what is due: for each schedule the last whole period, once. Every receiver gets the report as they would see it
 * on the screen, with their own branches and without what they may not see.
 */
export async function sendScheduledReports(ctx: Ctx): Promise<void> {
  const schedules = await ctx.tx.selectFrom('insights.reportSchedule').selectAll().forUpdate().execute()
  if (schedules.length === 0) return
  const branch = await ctx.tx
    .selectFrom('identity.branch')
    .select('id')
    .where('deletedAt', 'is', null)
    .orderBy('createdAt')
    .limit(1)
    .executeTakeFirst()
  if (!branch) return
  const today = await tradingDay(ctx, branch.id)
  for (const schedule of schedules) {
    const period = lastWholePeriod(schedule.every, today)
    const key = `${period.from}..${period.to}`
    if (schedule.lastSent === key) continue
    for (const userId of schedule.userIds) {
      await sendTo(ctx, userId, schedule, period)
    }
    await ctx.tx
      .updateTable('insights.reportSchedule')
      .set({ lastSent: key })
      .where('id', '=', schedule.id)
      .execute()
  }
}

async function sendTo(
  ctx: Ctx,
  userId: string,
  schedule: { id: string; report: string; forBranchId: string | null; compare: string },
  period: { from: string; to: string },
) {
  const user = await ctx.tx
    .selectFrom('identity.appUser')
    .select(['name', 'language', 'status', 'deletedAt'])
    .where('id', '=', userId)
    .executeTakeFirst()
  if (user?.status !== 'active' || user.deletedAt) return
  const actor = {
    ...SYSTEM_ACTOR,
    kind: 'user' as const,
    id: userId,
    name: user.name,
    ...(await permissionsOfUser(ctx.tx, userId)),
  }
  const theirs = new Ctx({
    tx: ctx.tx,
    companyId: ctx.companyId,
    branchId: null,
    actor,
    now: ctx.now,
    services: ctx.services,
  })
  const kind = schedule.report as ReportKind
  let found: Awaited<ReturnType<typeof report>>
  try {
    found = await report(theirs, kind, {
      ...period,
      compare: schedule.compare as ReportSchedule['compare'],
      ...(schedule.forBranchId ? { branchId: schedule.forBranchId } : {}),
    })
  } catch (error) {
    // Rights were taken away since the schedule was made: they get nothing.
    if (error instanceof AppError && error.status === 403) return
    throw error
  }
  const sheet = reportSheet(found, user.language === 'ar' ? 'ar' : 'en')
  const file = await saveFile(ctx, {
    data: sheet.data,
    mime: XLSX,
    name: `${kind}-${period.from}-${period.to}.xlsx`,
    origin: 'document',
    isPublic: false,
  })
  await protectFile(ctx, file.id, 'insights.view')
  const query = new URLSearchParams({
    ...period,
    ...(schedule.forBranchId ? { branchId: schedule.forBranchId } : {}),
  })
  const en = reportSheet(found, 'en').title
  const ar = reportSheet(found, 'ar').title
  // A branch that has not been heard from is missing from the file, and the message says so.
  const gaps = (await reach(theirs)).missing.filter(
    (m) =>
      (!schedule.forBranchId || m.branchId === schedule.forBranchId) &&
      localDate(new Date(m.since)) <= period.to,
  )
  const named = (language: 'en' | 'ar') =>
    gaps.map((m) => (language === 'ar' ? (m.nameAr ?? m.name) : m.name)).join(language === 'ar' ? '، ' : ', ')
  await ctx.notify({
    kind: 'insights.report_ready',
    userId,
    branchId: schedule.forBranchId,
    params: { from: period.from, to: period.to, name: en, nameAr: ar },
    link: `/reports/${kind}?${query}`,
    fileId: file.id,
    away: {
      en: `${en}, ${period.from} to ${period.to}.${gaps.length ? ` Not complete: nothing newer from ${named('en')}.` : ''}`,
      ar: `${ar}، من ${period.from} إلى ${period.to}.${gaps.length ? ` غير مكتمل: لا جديد من ${named('ar')}.` : ''}`,
    },
    dedupeKey: `insights.report:${schedule.id}:${period.from}:${userId}`,
  })
}
