/** Contractors' visits, who was ill, what the cameras flagged and the rating on display. Only added. */
import type {
  BodyOf,
  CameraFlags,
  ContractorVisit,
  complianceApi,
  Illness,
  Rating,
} from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import { CAMERA_FLAGS } from '@mubinflow/uae-rules'
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { protectFile } from '../../../platform/files.ts'
import { checkFiles, currentBranch, today } from './shared.ts'

const ok = { ok: true as const }
const notAhead = (ctx: Ctx, day: string) => {
  if (day > today(ctx)) throw invalid('date_ahead', 'This day has not come yet')
}

export async function addContractorVisit(ctx: Ctx, input: BodyOf<typeof complianceApi.addContractorVisit>) {
  notAhead(ctx, input.visitedOn)
  await checkFiles(ctx, input.fileIds)
  await ctx.tx
    .insertInto('compliance.contractorVisit')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      kind: input.kind,
      contractor: input.contractor,
      technician: input.technician || null,
      visitedOn: input.visitedOn,
      findings: input.findings || null,
      nextDueOn: input.nextDueOn ?? null,
      fileIds: input.fileIds,
      recordedByName: ctx.actor.name,
      recordedAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('compliance.contractor_visited', {
    entity: 'branch',
    entityId: ctx.branch,
    details: { contractor: input.contractor, kind: input.kind },
  })
  await ctx.live('compliance')
  return ok
}

export async function contractorVisits(ctx: Ctx): Promise<ContractorVisit[]> {
  const rows = await ctx.tx
    .selectFrom('compliance.contractorVisit')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .orderBy('visitedOn', 'desc')
    .orderBy('id', 'desc')
    .limit(1000)
    .execute()
  return rows.map((r) => ({ ...r, kind: r.kind as ContractorVisit['kind'] }))
}

export async function addIllness(ctx: Ctx, input: BodyOf<typeof complianceApi.addIllness>) {
  notAhead(ctx, input.reportedOn)
  const id = ctx.newId()
  await ctx.tx
    .insertInto('compliance.illness')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      personSealed: await ctx.seal(input.person),
      symptomsSealed: await ctx.seal(input.symptoms),
      reportedOn: input.reportedOn,
      action: input.action,
      recordedByName: ctx.actor.name,
      recordedAt: ctx.now.toISOString(),
    })
    .execute()
  // The log says that somebody was recorded, not who or what is wrong with them.
  await ctx.audit('compliance.illness_recorded', { entity: 'illness', entityId: id })
  await ctx.live('compliance')
  return ok
}

export async function returnFromIllness(
  ctx: Ctx,
  illnessId: string,
  input: BodyOf<typeof complianceApi.returnFromIllness>,
) {
  notAhead(ctx, input.returnedOn)
  await ctx.lock(`compliance.illness:${illnessId}`)
  const illness = await ctx.tx
    .selectFrom('compliance.illness')
    .select('reportedOn')
    .where('id', '=', illnessId)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!illness) throw notFound('Record')
  if (input.returnedOn < illness.reportedOn) {
    throw invalid('return_before_illness', 'The return is before the day they reported ill')
  }
  const done = await ctx.tx
    .selectFrom('compliance.illnessReturn')
    .select('id')
    .where('illnessId', '=', illnessId)
    .executeTakeFirst()
  if (done) throw conflict('already_recorded', 'Someone already recorded this')
  await checkFiles(ctx, input.fileIds)
  // A doctor's note is health data: only whoever manages compliance opens it.
  for (const file of input.fileIds) await protectFile(ctx, file, 'compliance.manage')
  await ctx.tx
    .insertInto('compliance.illnessReturn')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      illnessId,
      returnedOn: input.returnedOn,
      noteSealed: input.note ? await ctx.seal(input.note) : null,
      fileIds: input.fileIds,
      recordedByName: ctx.actor.name,
      recordedAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('compliance.illness_returned', { entity: 'illness', entityId: illnessId })
  await ctx.live('compliance')
  return ok
}

export async function illnesses(ctx: Ctx): Promise<Illness[]> {
  const rows = await ctx.tx
    .selectFrom('compliance.illness as i')
    .leftJoin('compliance.illnessReturn as r', 'r.illnessId', 'i.id')
    .select([
      'i.id',
      'i.personSealed',
      'i.symptomsSealed',
      'i.reportedOn',
      'i.action',
      'i.recordedByName',
      'r.returnedOn',
      'r.noteSealed',
      'r.fileIds',
      'r.recordedByName as returnedByName',
    ])
    .where('i.branchId', '=', ctx.branch)
    .orderBy('i.reportedOn', 'desc')
    .orderBy('i.id', 'desc')
    .limit(500)
    .execute()
  const plain = await ctx.unseal(
    rows.flatMap((r) => [r.personSealed, r.symptomsSealed, ...(r.noteSealed ? [r.noteSealed] : [])]),
  )
  let next = 0
  return rows.map((r) => {
    const person = plain[next++] ?? ''
    const symptoms = plain[next++] ?? ''
    const note = r.noteSealed ? (plain[next++] ?? null) : null
    return {
      id: r.id,
      person,
      symptoms,
      reportedOn: r.reportedOn,
      action: r.action as Illness['action'],
      recordedByName: r.recordedByName,
      returned: r.returnedOn
        ? { returnedOn: r.returnedOn, note, fileIds: r.fileIds ?? [], byName: r.returnedByName ?? '' }
        : null,
    }
  })
}

const WARN_KEY = 'compliance.camera_warn_at'
const WarnAt = z.object({ warnAt: z.int().min(1).max(10) })

async function warnAt(ctx: Ctx, branchId: string): Promise<number> {
  const row = await ctx.tx
    .selectFrom('platform.setting')
    .select('value')
    .where('key', '=', WARN_KEY)
    .where('branchId', '=', branchId)
    .executeTakeFirst()
  return row ? WarnAt.parse(row.value).warnAt : CAMERA_FLAGS.inADay
}

export async function saveCameraWarnAt(ctx: Ctx, body: z.output<typeof WarnAt>) {
  await ctx.saveSetting(WARN_KEY, body, ctx.branch)
  await ctx.audit('compliance.camera_warning_changed', {
    entity: 'branch',
    entityId: ctx.branch,
    details: body,
  })
  await ctx.live('compliance')
  return ok
}

const flagsOn = (ctx: Ctx, branchId: string, day: string) =>
  ctx.tx
    .selectFrom('compliance.cameraFlag')
    .select('id')
    .where('branchId', '=', branchId)
    .where('businessDay', '=', day)
    .execute()

export async function addCameraFlag(ctx: Ctx, input: BodyOf<typeof complianceApi.addCameraFlag>) {
  const branch = await currentBranch(ctx)
  const at = new Date(input.flaggedAt)
  if (at > ctx.now) throw invalid('date_ahead', 'This time has not come yet')
  const day = businessDay(at, branch.closingHour)
  await ctx.lock(`compliance.camera:${branch.id}:${day}`)
  await ctx.tx
    .insertInto('compliance.cameraFlag')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: branch.id,
      businessDay: day,
      flaggedAt: at.toISOString(),
      what: input.what,
      correctiveAction: input.correctiveAction,
      recordedByName: ctx.actor.name,
      recordedAt: ctx.now.toISOString(),
    })
    .execute()
  const count = (await flagsOn(ctx, branch.id, day)).length
  if (count >= (await warnAt(ctx, branch.id))) {
    await ctx.notify({
      kind: 'compliance.camera_flags',
      severity: 'critical',
      params: { count },
      link: '/compliance/safety',
      permission: 'compliance.manage',
      branchId: branch.id,
      dedupeKey: `compliance.camera:${branch.id}:${day}`,
    })
  }
  await ctx.audit('compliance.camera_flagged', {
    entity: 'branch',
    entityId: branch.id,
    details: { what: input.what },
  })
  await ctx.live('compliance')
  return ok
}

export async function cameraFlags(ctx: Ctx): Promise<CameraFlags> {
  const branch = await currentBranch(ctx)
  const flags = await ctx.tx
    .selectFrom('compliance.cameraFlag')
    .select(['id', 'flaggedAt', 'what', 'correctiveAction', 'recordedByName', 'businessDay'])
    .where('branchId', '=', branch.id)
    .orderBy('flaggedAt', 'desc')
    .orderBy('id', 'desc')
    .limit(500)
    .execute()
  const day = businessDay(ctx.now, branch.closingHour)
  return {
    warnAt: await warnAt(ctx, branch.id),
    today: flags.filter((f) => f.businessDay === day).length,
    flags: flags.map(({ businessDay: _, ...flag }) => flag),
  }
}

export async function currentRating(ctx: Ctx, branchId: string = ctx.branch): Promise<Rating | null> {
  const row = await ctx.tx
    .selectFrom('compliance.rating')
    .select(['level', 'link', 'awardedOn'])
    .where('branchId', '=', branchId)
    .orderBy('awardedOn', 'desc')
    .orderBy('recordedAt', 'desc')
    .limit(1)
    .executeTakeFirst()
  return row ?? null
}

export async function saveRating(ctx: Ctx, input: BodyOf<typeof complianceApi.saveRating>) {
  notAhead(ctx, input.awardedOn)
  await ctx.tx
    .insertInto('compliance.rating')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      level: input.level,
      link: input.link ?? null,
      awardedOn: input.awardedOn,
      recordedByName: ctx.actor.name,
      recordedAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('compliance.rating_recorded', {
    entity: 'branch',
    entityId: ctx.branch,
    details: { level: input.level },
  })
  await ctx.live('compliance')
  return ok
}
