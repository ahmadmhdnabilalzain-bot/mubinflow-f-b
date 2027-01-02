import type {
  BodyOf,
  Branch,
  complianceApi,
  ViolationPlan,
  Visit,
  VisitInput,
  VisitSearch,
} from '@mubinflow/contracts'
import { gradeBelowPermit } from '@mubinflow/uae-rules'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { protectFile } from '../../../platform/files.ts'
import { listBranches } from '../../identity/index.ts'
import { finesOfViolations } from './fines.ts'
import { checkFiles, currentBranch, today } from './shared.ts'

/** The branches whose visits the person may see, or only the one they are in. */
async function branchesSeen(ctx: Ctx, every: boolean): Promise<string[]> {
  if (!every) return [ctx.branch]
  return (await listBranches(ctx)).filter((b) => ctx.inBranch(b.id).can('compliance.view')).map((b) => b.id)
}

const like = (text: string) => `%${text.replace(/[\\%_]/g, '\\$&')}%`

export async function listVisits(ctx: Ctx, search: z.output<typeof VisitSearch> = {}): Promise<Visit[]> {
  const branchIds = await branchesSeen(ctx, search.everyBranch === 'yes')
  let query = ctx.tx
    .selectFrom('compliance.visit as v')
    .selectAll('v')
    .where('v.branchId', 'in', branchIds)
    .orderBy('v.visitedOn', 'desc')
    .orderBy('v.recordedAt', 'desc')
  if (search.authority) query = query.where('v.authority', 'ilike', like(search.authority))
  if (search.from) query = query.where('v.visitedOn', '>=', search.from)
  if (search.to) query = query.where('v.visitedOn', '<=', search.to)
  if (search.text) {
    const wanted = like(search.text)
    query = query.where((eb) =>
      eb.or([
        eb('v.reportText', 'ilike', wanted),
        eb('v.note', 'ilike', wanted),
        eb('v.inspector', 'ilike', wanted),
        eb('v.authority', 'ilike', wanted),
        eb.exists(
          eb
            .selectFrom('compliance.violation as x')
            .select('x.id')
            .whereRef('x.visitId', '=', 'v.id')
            .where('x.text', 'ilike', wanted),
        ),
      ]),
    )
  }
  const visits = await query.execute()
  if (visits.length === 0) return []
  const violations = await ctx.tx
    .selectFrom('compliance.violation')
    .selectAll()
    .where(
      'visitId',
      'in',
      visits.map((v) => v.id),
    )
    .orderBy('deadline')
    .execute()
  const day = today(ctx)
  return visits.map((v) => ({
    id: v.id,
    branchId: v.branchId,
    reportText: v.reportText,
    visitedOn: v.visitedOn,
    authority: v.authority,
    inspector: v.inspector,
    result: v.result,
    score: v.score,
    grade: v.grade,
    note: v.note,
    fileIds: v.fileIds,
    recordedByName: v.recordedByName,
    violations: violations
      .filter((x) => x.visitId === v.id)
      .map((x) => ({
        id: x.id,
        text: x.text,
        severity: x.severity,
        deadline: x.deadline,
        fineFils: x.fineFils,
        photoIds: x.photoIds,
        status: x.status,
        overdue: x.status === 'open' && !!x.deadline && x.deadline < day,
        closedNote: x.closedNote,
        closedByName: x.closedByName,
        closedAt: x.closedAt,
        proofIds: x.proofIds,
        assigneeName: x.assigneeName,
      })),
  }))
}

/** How many remarks are still to be put right in these branches, and how many are past their day. */
export async function openRemarks(ctx: Ctx, branchIds: readonly string[]) {
  const rows = await ctx.tx
    .selectFrom('compliance.violation')
    .select('deadline')
    .where('branchId', 'in', branchIds)
    .where('status', '=', 'open')
    .execute()
  const day = today(ctx)
  return { open: rows.length, overdue: rows.filter((r) => r.deadline && r.deadline < day).length }
}

/** Says who puts a remark right, and by when. */
export async function planViolation(ctx: Ctx, id: string, plan: z.output<typeof ViolationPlan>) {
  const row = await ctx.tx
    .selectFrom('compliance.violation')
    .select(['status'])
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Violation')
  if (row.status === 'closed') throw conflict('already_closed', 'This violation is already closed')
  const values = { assigneeName: plan.assigneeName || null, deadline: plan.deadline ?? null }
  await ctx.tx.updateTable('compliance.violation').set(values).where('id', '=', id).execute()
  await ctx.audit('compliance.violation_planned', { entity: 'violation', entityId: id, details: values })
  await ctx.live('compliance')
  return { ok: true as const }
}

/** The grade of the latest visit that gave one, when no permit is issued on it. */
export async function lowGradeOf(ctx: Ctx, branch: Pick<Branch, 'id' | 'emirate'>): Promise<string | null> {
  const last = await ctx.tx
    .selectFrom('compliance.visit')
    .select('grade')
    .where('branchId', '=', branch.id)
    .where('grade', 'is not', null)
    .orderBy('visitedOn', 'desc')
    .orderBy('recordedAt', 'desc')
    .limit(1)
    .executeTakeFirst()
  return last && gradeBelowPermit(branch.emirate, today(ctx), last.grade) ? last.grade : null
}

export async function addVisit(ctx: Ctx, input: VisitInput) {
  const violations = input.violations ?? []
  const papers = [...(input.fileIds ?? []), ...violations.flatMap((v) => v.photoIds ?? [])]
  await checkFiles(ctx, papers)
  for (const fileId of papers) await protectFile(ctx, fileId, 'compliance.view')
  if (input.visitedOn > today(ctx)) throw invalid('date_in_future', 'The date cannot be in the future')
  const id = ctx.newId()
  await ctx.tx
    .insertInto('compliance.visit')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      visitedOn: input.visitedOn,
      authority: input.authority,
      inspector: input.inspector || null,
      result: input.result,
      score: input.score ?? null,
      grade: input.grade || null,
      note: input.note || null,
      fileIds: input.fileIds ?? [],
      reportText: input.reportText || null,
      recordedByName: ctx.actor.name,
      recordedAt: ctx.now.toISOString(),
    })
    .execute()
  if (violations.length > 0) {
    const numbered = violations.map((v) => ({ ...v, id: ctx.newId() }))
    await ctx.tx
      .insertInto('compliance.violation')
      .values(
        numbered.map((v) => ({
          id: v.id,
          companyId: ctx.companyId,
          branchId: ctx.branch,
          visitId: id,
          text: v.text,
          severity: v.severity,
          deadline: v.deadline ?? null,
          fineFils: v.fineFils ?? 0,
          photoIds: v.photoIds ?? [],
          assigneeName: v.assigneeName || null,
        })),
      )
      .execute()
    await finesOfViolations(
      ctx,
      input,
      numbered.map((v) => ({
        id: v.id,
        text: v.text,
        fineFils: v.fineFils ?? 0,
        photoIds: v.photoIds ?? [],
      })),
    )
  }
  const branch = await currentBranch(ctx)
  if (gradeBelowPermit(branch.emirate, today(ctx), input.grade || null)) {
    await ctx.notify({
      kind: 'compliance.grade_low',
      severity: 'critical',
      params: { grade: input.grade ?? '' },
      link: '/compliance/inspection',
      permission: 'compliance.manage',
      branchId: branch.id,
      dedupeKey: `compliance.grade:${id}`,
    })
  }
  await ctx.audit('compliance.inspection_recorded', {
    entity: 'visit',
    entityId: id,
    details: { authority: input.authority, result: input.result, violations: violations.length },
  })
  await ctx.live('compliance')
  return { id }
}

export async function closeViolation(
  ctx: Ctx,
  id: string,
  body: BodyOf<typeof complianceApi.closeViolation>,
) {
  const row = await ctx.tx
    .selectFrom('compliance.violation')
    .select(['status', 'text'])
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Violation')
  if (row.status === 'closed') throw conflict('already_closed', 'This violation is already closed')
  await checkFiles(ctx, body.proofIds)
  for (const fileId of body.proofIds) await protectFile(ctx, fileId, 'compliance.view')
  await ctx.tx
    .updateTable('compliance.violation')
    .set({
      status: 'closed',
      closedNote: body.note,
      closedAt: ctx.now.toISOString(),
      closedByName: ctx.actor.name,
      proofIds: body.proofIds,
    })
    .where('id', '=', id)
    .execute()
  await ctx.audit('compliance.violation_closed', {
    entity: 'violation',
    entityId: id,
    details: { note: body.note },
  })
  await ctx.live('compliance')
  return { ok: true as const }
}
