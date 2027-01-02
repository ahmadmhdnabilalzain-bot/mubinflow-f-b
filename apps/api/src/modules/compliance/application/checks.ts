import type {
  BodyOf,
  Branch,
  CheckEntry,
  CheckKindKey,
  ChemicalInput,
  complianceApi,
  Equipment,
  EquipmentInput,
  Limits,
  MissedCheck,
  Task,
  Today,
} from '@mubinflow/contracts'
import { addDays, businessDay, localDate } from '@mubinflow/core'
import {
  CHECK_KINDS,
  CHECK_RULES,
  COOLING,
  CORRECTIVE_ACTIONS,
  defaultTimes,
  EQUIPMENT_CHECK,
  GRACE_MINUTES,
  isStricter,
  legalLimits,
  limitsFor,
  RECEIVING_CHECKS_A_DAY,
  RECHECK_MINUTES,
  THAWING,
  timesProblem,
} from '@mubinflow/uae-rules'
import type { Selectable } from 'kysely'
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import type { DB } from '../../../platform/db-types.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { protectFile } from '../../../platform/files.ts'
import { slotStatus, slotsOn } from '../domain/calendar.ts'
import { adviseMachine } from '../domain/equipment-life.ts'
import { judge, missingAnswer, type Problem, RECHECKED, timerMinutes } from '../domain/judge.ts'
import { checkFiles, currentBranch, own, PENALTY_PARAMS, type Text, today } from './shared.ts'

type PlanRow = Selectable<DB['compliance.checkPlan']>
type LogRow = Selectable<DB['compliance.safetyLog']>

const LIMITS_KEY = 'compliance.limits'
const OwnLimits = z.record(
  z.string(),
  z.object({ maxTenthC: z.number().optional(), minTenthC: z.number().optional() }),
)

async function ownLimits(ctx: Ctx, branchId: string): Promise<z.output<typeof OwnLimits>> {
  const row = await ctx.tx
    .selectFrom('platform.setting')
    .select('value')
    .where('key', '=', LIMITS_KEY)
    .where('branchId', '=', branchId)
    .executeTakeFirst()
  return row ? OwnLimits.parse(row.value) : {}
}

const POSITION_KEY = 'compliance.record_position'
const PositionRule = z.object({ record: z.boolean() })

export async function recordsPosition(ctx: Ctx, branchId: string): Promise<boolean> {
  const row = await ctx.tx
    .selectFrom('platform.setting')
    .select('value')
    .where('key', '=', POSITION_KEY)
    .where('branchId', '=', branchId)
    .executeTakeFirst()
  return row ? PositionRule.parse(row.value).record : false
}

export async function positionRule(ctx: Ctx) {
  return { record: await recordsPosition(ctx, ctx.branch) }
}

export async function savePositionRule(ctx: Ctx, body: z.output<typeof PositionRule>) {
  await ctx.saveSetting(POSITION_KEY, body, ctx.branch)
  await ctx.audit('compliance.position_changed', { entity: 'branch', entityId: ctx.branch, details: body })
  await ctx.live('compliance.checks')
  return { ok: true as const }
}

const THAW_KEY = 'compliance.thawing'
const ThawRule = z.object({ cookWithinHours: z.int().min(1).max(168) })
/** A reheated food may not be cooled again. Cooked long enough ago, the same name is a new batch. */
const REHEATED_MEMORY_HOURS = 12

async function ownThawRule(ctx: Ctx, branchId: string) {
  const row = await ctx.tx
    .selectFrom('platform.setting')
    .select('value')
    .where('key', '=', THAW_KEY)
    .where('branchId', '=', branchId)
    .executeTakeFirst()
  return row ? ThawRule.parse(row.value) : null
}

/** The venue's own figure for cooking thawed food, or the unsure one of the research until it confirms. */
export async function thawRule(ctx: Ctx) {
  const own = await ownThawRule(ctx, ctx.branch)
  return {
    cookWithinHours: own?.cookWithinHours ?? THAWING.cookWithinHours,
    confirmed: own !== null,
    source: THAWING.source,
    confidence: THAWING.confidence,
  }
}

export async function saveThawRule(ctx: Ctx, body: z.output<typeof ThawRule>) {
  await ctx.saveSetting(THAW_KEY, body, ctx.branch)
  await ctx.audit('compliance.thawing_changed', { entity: 'branch', entityId: ctx.branch, details: body })
  await ctx.live('compliance.checks')
  return { ok: true as const }
}

const planTitle = (plan: { kind: string; title: string | null; titleAr: string | null }): Text =>
  plan.title ? own(plan.title, plan.titleAr) : CHECK_RULES[plan.kind as CheckKindKey].name

const plansOf = (ctx: Ctx, branchId: string) =>
  ctx.tx.selectFrom('compliance.checkPlan').selectAll().where('branchId', '=', branchId)

async function equipmentNames(ctx: Ctx, branchId: string): Promise<Map<string, string>> {
  const rows = await ctx.tx
    .selectFrom('compliance.equipment')
    .select(['id', 'name'])
    .where('branchId', '=', branchId)
    .execute()
  return new Map(rows.map((r) => [r.id, r.name]))
}

const logsOf = (ctx: Ctx, branchId: string) =>
  ctx.tx.selectFrom('compliance.safetyLog').selectAll().where('branchId', '=', branchId)

/** The record that counts for each original: its last correction. */
function effective(logs: LogRow[]): Map<string, LogRow> {
  const correctedBy = new Map(logs.flatMap((l) => (l.correctsId ? [[l.correctsId, l] as const] : [])))
  const result = new Map<string, LogRow>()
  for (const log of logs) {
    if (log.correctsId) continue
    let current = log
    for (let next = correctedBy.get(current.id); next; next = correctedBy.get(current.id)) current = next
    result.set(log.id, current)
  }
  return result
}

// ----- What is due -----

interface DayState {
  tasks: Task[]
  rechecks: Today['rechecks']
  coolings: Today['coolings']
  timers: Today['timers']
}

/** Food out of temperature or thawing that nobody has served, cooked or thrown away yet. */
export async function openTimers(ctx: Ctx, branchId: string): Promise<Today['timers']> {
  const logs = await logsOf(ctx, branchId)
    .where('kind', 'in', ['holding', 'thawing'])
    // Longer than any thawing time the setting allows.
    .where('recordedAt', '>=', new Date(ctx.now.getTime() - 14 * 86_400_000).toISOString())
    .orderBy('recordedAt')
    .orderBy('id')
    .execute()
  const current = effective(logs)
  const followed = new Set(logs.flatMap((l) => (l.followsId ? [l.followsId] : [])))
  const thawHours = (await ownThawRule(ctx, branchId))?.cookWithinHours ?? THAWING.cookWithinHours
  const open: Today['timers'] = [...current].flatMap(([id, log]) => {
    const data = log.data as { stage?: string; startedAt?: string; storage?: 'hot' | 'chilled' }
    if (data.stage !== 'start' || followed.has(id)) return []
    const kind = log.kind as 'holding' | 'thawing'
    const startedAt = data.startedAt ?? log.recordedAt
    const storage = data.storage ?? null
    return [
      {
        logId: id,
        kind,
        food: log.subject ?? '',
        storage,
        startedAt,
        discardBy: new Date(
          Date.parse(startedAt) + timerMinutes(kind, storage, thawHours) * 60_000,
        ).toISOString(),
      },
    ]
  })
  // The most urgent first.
  return open.sort((a, b) => a.discardBy.localeCompare(b.discardBy))
}

/** Everything about today's checks of a branch. */
async function dayState(ctx: Ctx, branch: Branch): Promise<DayState & { businessDay: string }> {
  const day = businessDay(ctx.now, branch.closingHour)
  const plans = await plansOf(ctx, branch.id).execute()
  const names = await equipmentNames(ctx, branch.id)
  // Rechecks and coolings that are still open may be from yesterday.
  const logs = await logsOf(ctx, branch.id)
    .where('businessDay', '>=', addDays(day, -1))
    .orderBy('recordedAt')
    .orderBy('id')
    .execute()
  const current = effective(logs)
  const slotLogs = new Map(
    [...current.values()].flatMap((log) =>
      log.planId && log.dueAt ? [[`${log.planId}|${log.dueAt}`, log] as const] : [],
    ),
  )

  const lastByPlan = new Map<string, string>()
  const periodicKinds = plans.filter((p) => p.everyDays && !p.endsAt)
  if (periodicKinds.length > 0) {
    const done = await logsOf(ctx, branch.id)
      .where(
        'kind',
        'in',
        periodicKinds.map((p) => p.kind),
      )
      .orderBy('recordedAt')
      .execute()
    for (const plan of periodicKinds) {
      const last = done.filter((l) => l.kind === plan.kind && l.equipmentId === plan.equipmentId).at(-1)
      if (last) lastByPlan.set(plan.id, localDate(new Date(last.recordedAt)))
    }
  }

  const tasks: Task[] = []
  for (const plan of plans) {
    const about = {
      planId: plan.id,
      kind: plan.kind as CheckKindKey,
      title: planTitle(plan),
      equipmentId: plan.equipmentId,
      equipmentName: plan.equipmentId ? (names.get(plan.equipmentId) ?? null) : null,
    }
    if (plan.everyDays) {
      if (plan.endsAt) continue
      const last = lastByPlan.get(plan.id)
      const dueOn = last ? addDays(last, plan.everyDays) : localDate(new Date(plan.startsAt))
      const doneToday = last === today(ctx)
      const status = doneToday
        ? 'done'
        : today(ctx) > dueOn
          ? 'missed'
          : today(ctx) === dueOn
            ? 'due'
            : 'later'
      tasks.push({ ...about, dueAt: null, dueOn: doneToday ? today(ctx) : dueOn, status })
      continue
    }
    for (const dueAt of slotsOn(plan, day, branch.closingHour)) {
      const log = slotLogs.get(`${plan.id}|${dueAt}`)
      const status = log
        ? log.result === 'ok'
          ? 'done'
          : 'failed'
        : slotStatus(dueAt, ctx.now, GRACE_MINUTES)
      tasks.push({ ...about, dueAt, dueOn: day, status })
    }
  }
  tasks.sort(
    (a, b) => (a.dueAt ?? a.dueOn).localeCompare(b.dueAt ?? b.dueOn) || a.title.en.localeCompare(b.title.en),
  )

  const rechecked = new Set(logs.flatMap((l) => (l.recheckOf ? [l.recheckOf] : [])))
  const rechecks = [...current]
    .filter(
      ([id, log]) =>
        log.result === 'fail' && !rechecked.has(id) && RECHECKED.includes(log.kind as CheckKindKey),
    )
    .map(([id, log]) => ({
      logId: id,
      kind: log.kind as CheckKindKey,
      title: CHECK_RULES[log.kind as CheckKindKey].name,
      equipmentId: log.equipmentId,
      subject: log.subject ?? (log.equipmentId ? (names.get(log.equipmentId) ?? null) : null),
      tempTenthC: log.tempTenthC,
      dueAt: new Date(Date.parse(log.recordedAt) + RECHECK_MINUTES * 60_000).toISOString(),
    }))

  const followed = new Set(logs.flatMap((l) => (l.followsId ? [l.followsId] : [])))
  const coolings = [...current]
    .filter(([id, log]) => {
      const data = log.data as { stage?: string }
      // A failed cooling ends there: the food is thrown away or dealt with.
      return log.kind === 'cooling' && data.stage !== 'end' && log.result === 'ok' && !followed.has(id)
    })
    .map(([id, log]) => {
      const data = log.data as { stage: 'start' | 'mid'; startedAt?: string; roomTemperature?: boolean }
      const startedAt = data.startedAt ?? log.recordedAt
      const next: 'mid' | 'end' = data.stage === 'start' && !data.roomTemperature ? 'mid' : 'end'
      const within = data.roomTemperature
        ? COOLING.roomFood.withinMinutes
        : next === 'mid'
          ? COOLING.stage.withinMinutes
          : COOLING.end.withinMinutes
      return {
        logId: id,
        food: log.subject ?? '',
        startedAt,
        next,
        nextBy: new Date(Date.parse(startedAt) + within * 60_000).toISOString(),
        roomTemperature: data.roomTemperature ?? false,
      }
    })
  return { businessDay: day, tasks, rechecks, coolings, timers: await openTimers(ctx, branch.id) }
}

/** For the readiness line: checks missed today, and failed ones nobody looked at again. */
export async function checkHealth(ctx: Ctx, branch: Branch) {
  const state = await dayState(ctx, branch)
  return {
    missed: state.tasks.filter((t) => t.status === 'missed').length,
    rechecksOverdue: state.rechecks.filter((r) => Date.parse(r.dueAt) < ctx.now.getTime()).length,
  }
}

/** Delivery checks recorded today against what the authority expects, where it expects a number. */
async function receivingToday(ctx: Ctx, branch: Branch, day: string): Promise<Today['receiving']> {
  const rule = RECEIVING_CHECKS_A_DAY
  if (!rule.emirates.includes(branch.emirate) || rule.validFrom > day) return null
  const logs = await logsOf(ctx, branch.id)
    .where('kind', '=', 'delivery')
    .where('businessDay', '=', day)
    .where('correctsId', 'is', null)
    .execute()
  // A meal that reached a guest too late is filed as a delivery too, and is not goods coming in.
  return { done: logs.filter((l) => l.problem !== 'too_long').length, expected: rule.count }
}

export async function todayView(ctx: Ctx): Promise<Today> {
  const branch = await currentBranch(ctx)
  const state = await dayState(ctx, branch)
  const equipment = await ctx.tx
    .selectFrom('compliance.equipment')
    .select(['id', 'kind', 'name'])
    .where('branchId', '=', branch.id)
    .where('active', '=', true)
    .orderBy('name')
    .execute()
  const ownOnes = await ownLimits(ctx, branch.id)
  return {
    ...state,
    equipment,
    recordPosition: await recordsPosition(ctx, branch.id),
    receiving: await receivingToday(ctx, branch, state.businessDay),
    kinds: Object.fromEntries(
      CHECK_KINDS.map((kind) => [kind, { name: CHECK_RULES[kind].name, reads: CHECK_RULES[kind].reads }]),
    ),
    limits: Object.fromEntries(
      CHECK_KINDS.map((kind) => [kind, limitsFor(kind, branch.emirate, ownOnes[kind])]),
    ),
    actions: Object.fromEntries(Object.entries(CORRECTIVE_ACTIONS).map(([kind, list]) => [kind, [...list]])),
  }
}

// ----- Recording -----

export async function recordCheck(ctx: Ctx, input: BodyOf<typeof complianceApi.record>) {
  const branch = await currentBranch(ctx)
  await checkFiles(ctx, input.fileIds)
  // A signature is the person's own, not for every colleague to copy.
  if (input.signatureId) await protectFile(ctx, input.signatureId, 'compliance.view')
  const kind = input.kind

  const original = input.correctsId ? await oneLog(ctx, branch.id, input.correctsId) : null
  if (original) {
    if (original.kind !== kind) throw invalid('wrong_record', 'The correction is for another kind of check')
    if (!input.correctionReason) throw invalid('correction_reason_needed', 'Say why you are correcting it')
    await ctx.lock(`compliance.log:${original.id}`)
    const already = await logsOf(ctx, branch.id).where('correctsId', '=', original.id).executeTakeFirst()
    if (already) throw conflict('already_corrected', 'This record was already corrected')
  }

  let planId = original?.planId ?? input.planId ?? null
  let dueAt = original?.dueAt ?? null
  let equipmentId = original ? original.equipmentId : (input.equipmentId ?? null)
  let day = original?.businessDay ?? businessDay(ctx.now, branch.closingHour)
  let subject = input.subject || original?.subject || null

  if (!original && planId) {
    const plan = await plansOf(ctx, branch.id).where('id', '=', planId).executeTakeFirst()
    if (!plan || plan.kind !== kind) throw notFound('Check')
    equipmentId = plan.equipmentId
    subject ??= plan.title
    if (!plan.everyDays) {
      if (!input.dueAt) throw invalid('time_needed', 'Say which time this answers')
      dueAt = new Date(input.dueAt).toISOString()
      // The day the slot belongs to: a slot after midnight belongs to the evening before.
      day = businessDay(new Date(dueAt), branch.closingHour)
      const real = [day, addDays(day, -1)].some((d) =>
        slotsOn(plan, d, branch.closingHour).includes(dueAt as string),
      )
      if (!real) throw invalid('no_such_time', 'This check is not planned at that time')
      const status = slotStatus(dueAt, ctx.now, GRACE_MINUTES)
      if (status === 'later') throw invalid('too_early', 'It is too early for this check')
      // Filling a missed time afterwards would be back-dating.
      if (status === 'missed') {
        throw invalid('check_missed', 'This time has passed. Record a new reading instead.')
      }
      await ctx.lock(`compliance.slot:${plan.id}:${dueAt}`)
      const taken = await logsOf(ctx, branch.id)
        .where('planId', '=', plan.id)
        .where('dueAt', '=', dueAt)
        .executeTakeFirst()
      if (taken) throw conflict('already_recorded', 'Someone already recorded this check')
    }
  } else if (original) {
    planId = original.planId
  }

  if (equipmentId) {
    const equipment = await ctx.tx
      .selectFrom('compliance.equipment')
      .select(['kind', 'name'])
      .where('id', '=', equipmentId)
      .where('branchId', '=', branch.id)
      .executeTakeFirst()
    if (!equipment) throw notFound('Equipment')
    if ((kind === 'fridge' || kind === 'freezer') && equipment.kind !== kind) {
      throw invalid('wrong_record', 'The unit is not of this kind')
    }
  } else if (kind === 'fridge' || kind === 'freezer') {
    throw invalid('equipment_needed', 'Choose which unit you read')
  }

  const recheckOf = original ? original.recheckOf : (input.recheckOf ?? null)
  if (recheckOf && !original) {
    const failed = await oneLog(ctx, branch.id, recheckOf)
    if (failed.kind !== kind) throw invalid('wrong_record', 'The repeat check is for another kind of check')
    await ctx.lock(`compliance.log:${recheckOf}`)
    const done = await logsOf(ctx, branch.id).where('recheckOf', '=', recheckOf).executeTakeFirst()
    if (done) throw conflict('already_recorded', 'Someone already recorded this check')
    equipmentId = failed.equipmentId
    subject ??= failed.subject
  }

  // Cooling continues from an earlier reading. Its times come from the server's records.
  const followsId = original ? original.followsId : (input.followsId ?? null)
  let stage = input.stage ?? ((original?.data as { stage?: 'start' | 'mid' | 'end' })?.stage || null)
  let startedAt: string | undefined
  let roomTemperature = input.roomTemperature ?? false
  let storage = input.storage ?? (original?.data as { storage?: 'hot' | 'chilled' })?.storage ?? null
  const method = input.method ?? (original?.data as { method?: string })?.method ?? null
  const timed = kind === 'holding' || kind === 'thawing'
  if (kind === 'cooling' && !original && !followsId && subject && !input.freshBatch) {
    const reheated = await logsOf(ctx, branch.id)
      .where('kind', '=', 'reheating')
      .where(
        'recordedAt',
        '>=',
        new Date(ctx.now.getTime() - REHEATED_MEMORY_HOURS * 3_600_000).toISOString(),
      )
      .execute()
    const name = subject.trim().toLowerCase()
    if (reheated.some((r) => r.subject?.trim().toLowerCase() === name)) {
      throw invalid('never_recool', 'Reheated food is never cooled again. Throw it away.', { food: subject })
    }
  }
  if (timed) {
    stage ??= followsId ? 'end' : 'start'
    if (stage === 'mid' || (stage === 'start') === !!followsId) {
      throw invalid('wrong_stage', 'Continue one that was started')
    }
    if (followsId) {
      const before = await oneLog(ctx, branch.id, followsId)
      const data = before.data as { stage?: string; startedAt?: string; storage?: 'hot' | 'chilled' }
      if (before.kind !== kind || data.stage !== 'start') {
        throw invalid('wrong_stage', 'Continue one that was started')
      }
      startedAt = data.startedAt ?? before.recordedAt
      storage = data.storage ?? null
      subject = before.subject
      if (!original) {
        await ctx.lock(`compliance.log:${followsId}`)
        const next = await logsOf(ctx, branch.id).where('followsId', '=', followsId).executeTakeFirst()
        if (next) throw conflict('already_recorded', 'Someone already recorded this check')
      }
    } else {
      if (!subject) throw invalid('food_needed', 'Write which food it is')
      if (kind === 'holding' && storage !== 'hot' && storage !== 'chilled') {
        throw invalid('storage_needed', 'Say if the food is kept hot or cold')
      }
      if (kind === 'thawing' && !method) throw invalid('method_needed', 'Say how it is thawing')
      startedAt = original?.recordedAt ?? ctx.now.toISOString()
    }
  } else if (kind === 'cooling') {
    stage ??= followsId ? null : 'start'
    if (!stage || (stage === 'start') === !!followsId) {
      throw invalid('wrong_stage', 'Continue a cooling that was started')
    }
    if (followsId) {
      const before = await oneLog(ctx, branch.id, followsId)
      const data = before.data as { stage?: string; startedAt?: string; roomTemperature?: boolean }
      if (before.kind !== 'cooling' || data.stage === 'end' || data.stage === stage) {
        throw invalid('wrong_stage', 'Continue a cooling that was started')
      }
      startedAt = data.startedAt ?? before.recordedAt
      roomTemperature = data.roomTemperature ?? false
      subject = before.subject
      if (!original) {
        await ctx.lock(`compliance.log:${followsId}`)
        const next = await logsOf(ctx, branch.id).where('followsId', '=', followsId).executeTakeFirst()
        if (next) throw conflict('already_recorded', 'Someone already recorded this check')
      }
    } else {
      if (!subject) throw invalid('food_needed', 'Write which food is cooling')
      startedAt = original?.recordedAt ?? ctx.now.toISOString()
    }
  }

  if (kind === 'dispatch' && storage !== 'hot' && storage !== 'chilled') {
    throw invalid('storage_needed', 'Say if the food is kept hot or cold')
  }
  // Kept only where the branch asks for it: a person's whereabouts are not collected otherwise.
  const position = input.position && (await recordsPosition(ctx, branch.id)) ? input.position : null

  const reading = {
    kind,
    tempTenthC: input.tempTenthC,
    passed: input.passed,
    minutes: input.minutes,
    storage,
    emirate: branch.emirate,
    thawHours: kind === 'thawing' ? (await thawRule(ctx)).cookWithinHours : undefined,
    stage,
    roomTemperature,
    sinceStart: startedAt
      ? Math.floor(
          (Date.parse(original?.recordedAt ?? ctx.now.toISOString()) - Date.parse(startedAt)) / 60_000,
        )
      : undefined,
  }
  const missing = missingAnswer(reading)
  if (missing === 'temperature_needed') throw invalid(missing, 'Enter the temperature')
  if (missing === 'answer_needed') throw invalid(missing, 'Answer yes or no')

  const limits = limitsFor(kind, branch.emirate, (await ownLimits(ctx, branch.id))[kind])
  const problem = judge(reading, limits)
  if (problem && !input.correctiveAction) {
    throw invalid('corrective_action_needed', 'Outside the limit: say what you did about it', { problem })
  }

  const id = ctx.newId()
  const device = ctx.actor.deviceId
  await ctx.tx
    .insertInto('compliance.safetyLog')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: branch.id,
      kind,
      planId,
      equipmentId,
      subject,
      dueAt,
      businessDay: day,
      tempTenthC: input.tempTenthC ?? null,
      data: json({
        ...(stage ? { stage, startedAt, roomTemperature } : {}),
        ...(input.minutes === null || input.minutes === undefined ? {} : { minutes: input.minutes }),
        ...(storage ? { storage } : {}),
        ...(method ? { method } : {}),
        ...(input.freshBatch ? { freshBatch: true } : {}),
        ...(position ? { position } : {}),
        ...(input.passed === null || input.passed === undefined ? {} : { passed: input.passed }),
        limits,
      }),
      result: problem ? 'fail' : 'ok',
      problem,
      correctiveAction: input.correctiveAction || null,
      note: input.note || null,
      fileIds: input.signatureId ? [...input.fileIds, input.signatureId] : input.fileIds,
      followsId,
      correctsId: original?.id ?? null,
      correctionReason: original ? input.correctionReason : null,
      recheckOf,
      userId: ctx.actor.id,
      userName: ctx.actor.name,
      deviceId: device,
      deviceName: input.deviceName || null,
      deviceAt: input.deviceAt ?? null,
      recordedAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit(original ? 'compliance.record_corrected' : 'compliance.check_recorded', {
    entity: 'safety_log',
    entityId: id,
    details: {
      kind,
      result: problem ? 'fail' : 'ok',
      corrects: original?.id,
      reason: input.correctionReason,
    },
  })
  if (problem) await tellManager(ctx, branch.id, id, kind, equipmentId, subject)
  if (problem && !original && equipmentId && (kind === 'fridge' || kind === 'freezer')) {
    await ctx.emit('compliance.unit_too_warm', { equipmentId })
  }
  await ctx.live('compliance.checks', { branchId: branch.id })
  return { id, result: problem ? ('fail' as const) : ('ok' as const), problem: problem as Problem | null }
}

async function tellManager(
  ctx: Ctx,
  branchId: string,
  logId: string,
  kind: CheckKindKey,
  equipmentId: string | null,
  subject: string | null,
) {
  const name = equipmentId ? (await equipmentNames(ctx, branchId)).get(equipmentId) : subject
  const check = CHECK_RULES[kind].name
  await ctx.notify({
    kind: 'compliance.check_failed',
    severity: 'critical',
    params: { check: check.en, checkAr: check.ar, subject: name ?? '', ...PENALTY_PARAMS },
    link: '/compliance/safety',
    permission: 'compliance.manage',
    branchId,
    dedupeKey: `compliance.failed:${logId}`,
  })
}

async function oneLog(ctx: Ctx, branchId: string, id: string): Promise<LogRow> {
  const row = await logsOf(ctx, branchId).where('id', '=', id).executeTakeFirst()
  if (!row) throw notFound('Record')
  return row
}

// ----- History -----

function toEntry(
  log: LogRow,
  names: Map<string, string>,
  plans: Map<string, PlanRow>,
  correctedBy: Map<string, string>,
): CheckEntry {
  const plan = log.planId ? plans.get(log.planId) : undefined
  return {
    id: log.id,
    kind: log.kind as CheckKindKey,
    title: plan ? planTitle(plan) : CHECK_RULES[log.kind as CheckKindKey].name,
    equipmentId: log.equipmentId,
    equipmentName: log.equipmentId ? (names.get(log.equipmentId) ?? null) : null,
    planId: log.planId,
    subject: log.subject,
    dueAt: log.dueAt,
    businessDay: log.businessDay,
    tempTenthC: log.tempTenthC,
    stage: (log.data as { stage?: string }).stage ?? null,
    result: log.result,
    problem: log.problem,
    correctiveAction: log.correctiveAction,
    note: log.note,
    fileIds: log.fileIds,
    userName: log.userName,
    deviceName: log.deviceName,
    deviceAt: log.deviceAt,
    recordedAt: log.recordedAt,
    correctsId: log.correctsId,
    correctedById: correctedBy.get(log.id) ?? null,
    correctionReason: log.correctionReason,
    recheckOf: log.recheckOf,
    followsId: log.followsId,
    position: (log.data as { position?: CheckEntry['position'] }).position ?? null,
  }
}

/** Records of a period, and the scheduled checks nobody did. */
export async function records(
  ctx: Ctx,
  query: { from: string; to: string; kind?: CheckKindKey | undefined; equipmentId?: string | undefined },
): Promise<{ entries: CheckEntry[]; missed: MissedCheck[] }> {
  const branch = await currentBranch(ctx)
  if (query.to < query.from || addDays(query.from, 366) < query.to) {
    throw invalid('period_too_long', 'Choose at most one year')
  }
  let select = logsOf(ctx, branch.id)
    .where('businessDay', '>=', query.from)
    .where('businessDay', '<=', query.to)
  if (query.kind) select = select.where('kind', '=', query.kind)
  if (query.equipmentId) select = select.where('equipmentId', '=', query.equipmentId)
  const logs = await select.orderBy('recordedAt', 'desc').orderBy('id', 'desc').execute()
  const names = await equipmentNames(ctx, branch.id)
  const plans = await plansOf(ctx, branch.id).execute()
  const planById = new Map(plans.map((p) => [p.id, p]))
  const correctedBy = new Map(logs.flatMap((l) => (l.correctsId ? [[l.correctsId, l.id] as const] : [])))
  const answered = new Set(logs.flatMap((l) => (l.dueAt ? [`${l.planId}|${l.dueAt}`] : [])))

  const missed: MissedCheck[] = []
  const lastDay = [query.to, businessDay(ctx.now, branch.closingHour)].sort()[0] ?? query.to
  for (const plan of plans) {
    if (plan.everyDays) continue
    if (query.kind && plan.kind !== query.kind) continue
    if (query.equipmentId && plan.equipmentId !== query.equipmentId) continue
    const started = businessDay(new Date(plan.startsAt), branch.closingHour)
    const first = [started, query.from].sort()[1] ?? query.from
    for (let day = first; day <= lastDay; day = addDays(day, 1)) {
      for (const dueAt of slotsOn(plan, day, branch.closingHour)) {
        if (answered.has(`${plan.id}|${dueAt}`)) continue
        if (slotStatus(dueAt, ctx.now, GRACE_MINUTES) !== 'missed') continue
        missed.push({
          planId: plan.id,
          kind: plan.kind as CheckKindKey,
          title: planTitle(plan),
          equipmentName: plan.equipmentId ? (names.get(plan.equipmentId) ?? null) : null,
          dueAt,
        })
      }
    }
  }
  missed.sort((a, b) => b.dueAt.localeCompare(a.dueAt))
  return { entries: logs.map((l) => toEntry(l, names, planById, correctedBy)), missed }
}

// ----- Equipment -----

/** Whole months from one date to another. */
const monthsBetween = (from: string, to: string) =>
  (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 +
  (Number(to.slice(5, 7)) - Number(from.slice(5, 7))) -
  (to.slice(8) < from.slice(8) ? 1 : 0)

export async function listEquipment(ctx: Ctx, onlyId?: string): Promise<Equipment[]> {
  let query = ctx.tx
    .selectFrom('compliance.equipment')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .orderBy('name')
  if (onlyId) query = query.where('id', '=', onlyId)
  const rows = await query.execute()
  if (rows.length === 0) return []
  const ids = rows.map((r) => r.id)
  const events = await ctx.tx
    .selectFrom('compliance.equipmentEvent')
    .select(['equipmentId', 'kind', 'onDate', 'costFils', 'daysOut'])
    .where('equipmentId', 'in', ids)
    .orderBy('onDate')
    .execute()
  const services = events.filter((e) => e.kind === 'service')
  const yearAgo = addDays(today(ctx), -365)
  const ofYear = Map.groupBy(
    events.filter((e) => e.onDate >= yearAgo),
    (e) => e.equipmentId,
  )
  const readings = await ctx.tx
    .selectFrom('compliance.safetyLog')
    .distinctOn('equipmentId')
    .select(['equipmentId', 'tempTenthC', 'recordedAt'])
    .where('equipmentId', 'in', ids)
    .orderBy('equipmentId')
    .orderBy('recordedAt', 'desc')
    .execute()
  const lastService = new Map(services.map((s) => [s.equipmentId, s.onDate]))
  const lastReading = new Map(readings.map((r) => [r.equipmentId, r]))
  return rows.map((r) => {
    const serviced = lastService.get(r.id) ?? null
    let serviceDueOn: string | null = null
    if (r.serviceEveryMonths && serviced) {
      const date = new Date(`${serviced}T00:00:00Z`)
      date.setUTCMonth(date.getUTCMonth() + r.serviceEveryMonths)
      serviceDueOn = date.toISOString().slice(0, 10)
    }
    const year = ofYear.get(r.id) ?? []
    const facts = {
      newPriceFils: r.newPriceFils === null ? null : Number(r.newPriceFils),
      lifeYears: r.lifeYears,
      repairs: year.filter((e) => e.kind === 'repair').length,
      repairCostFils: year
        .filter((e) => e.kind === 'repair')
        .reduce((sum, e) => sum + Number(e.costFils ?? 0), 0),
      daysOut: year.reduce((sum, e) => sum + (e.daysOut ?? 0), 0),
    }
    return {
      ...facts,
      ...adviseMachine({ ...facts, ageMonths: r.boughtOn ? monthsBetween(r.boughtOn, today(ctx)) : null }),
      boughtOn: r.boughtOn,
      id: r.id,
      kind: r.kind,
      name: r.name,
      location: r.location,
      serial: r.serial,
      serviceEveryMonths: r.serviceEveryMonths,
      active: r.active,
      lastServiceOn: serviced,
      serviceDueOn,
      lastTempTenthC: lastReading.get(r.id)?.tempTenthC ?? null,
      lastCheckedAt: lastReading.get(r.id)?.recordedAt ?? null,
    }
  })
}

export async function equipmentDetail(ctx: Ctx, id: string, days: number) {
  const branch = await currentBranch(ctx)
  const [equipment] = await listEquipment(ctx, id)
  if (!equipment) throw notFound('Equipment')
  const check = EQUIPMENT_CHECK[equipment.kind]
  const logs = await logsOf(ctx, branch.id)
    .where('equipmentId', '=', id)
    .where('businessDay', '>=', addDays(today(ctx), -days))
    .orderBy('recordedAt')
    .execute()
  const corrected = new Set(logs.flatMap((l) => (l.correctsId ? [l.correctsId] : [])))
  const events = await ctx.tx
    .selectFrom('compliance.equipmentEvent')
    .selectAll()
    .where('equipmentId', '=', id)
    .orderBy('onDate', 'desc')
    .orderBy('recordedAt', 'desc')
    .execute()
  const ownOnes = await ownLimits(ctx, branch.id)
  return {
    ...equipment,
    limits: check ? limitsFor(check, branch.emirate, ownOnes[check]) : {},
    readings: logs
      .filter((l) => l.tempTenthC !== null && !corrected.has(l.id))
      .map((l) => ({ at: l.recordedAt, tempTenthC: l.tempTenthC ?? 0, result: l.result })),
    events: events.map((e) => ({
      id: e.id,
      kind: e.kind,
      onDate: e.onDate,
      note: e.note,
      fileIds: e.fileIds,
      recordedByName: e.recordedByName,
      costFils: e.costFils === null ? null : Number(e.costFils),
      daysOut: e.daysOut,
    })),
  }
}

async function endPlans(ctx: Ctx, branchId: string, key: string): Promise<void> {
  await ctx.tx
    .updateTable('compliance.checkPlan')
    .set({ endsAt: ctx.now.toISOString() })
    .where('branchId', '=', branchId)
    .where('key', '=', key)
    .where('endsAt', 'is', null)
    .execute()
}

export async function saveEquipment(ctx: Ctx, id: string, input: EquipmentInput) {
  const branch = await currentBranch(ctx)
  await ctx.lock(`compliance.setup:${branch.id}`)
  const existing = await ctx.tx
    .selectFrom('compliance.equipment')
    .select(['branchId', 'kind'])
    .where('id', '=', id)
    .executeTakeFirst()
  if (existing && existing.branchId !== branch.id) throw notFound('Equipment')
  if (existing && existing.kind !== input.kind) {
    throw invalid('kind_fixed', 'Add new equipment instead of changing what this one is')
  }
  const values = {
    name: input.name,
    location: input.location || null,
    serial: input.serial || null,
    serviceEveryMonths: input.serviceEveryMonths ?? null,
    active: input.active ?? true,
    boughtOn: input.boughtOn ?? null,
    newPriceFils: input.newPriceFils ?? null,
    lifeYears: input.lifeYears ?? null,
  }
  if (values.boughtOn && values.boughtOn > today(ctx)) {
    throw invalid('date_in_future', 'The date cannot be in the future')
  }
  await ctx.tx
    .insertInto('compliance.equipment')
    .values({ id, companyId: ctx.companyId, branchId: branch.id, kind: input.kind, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()

  const check = EQUIPMENT_CHECK[input.kind]
  const key = `equipment:${id}`
  const planned = await plansOf(ctx, branch.id)
    .where('key', '=', key)
    .where('endsAt', 'is', null)
    .executeTakeFirst()
  if (!values.active) await endPlans(ctx, branch.id, key)
  else if (check && !planned) {
    const everyDays = CHECK_RULES[check].everyDays ?? null
    await ctx.tx
      .insertInto('compliance.checkPlan')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: branch.id,
        kind: check,
        key,
        equipmentId: id,
        times: everyDays ? [] : defaultTimes(check, branch.venueTypes),
        everyDays,
        startsAt: ctx.now.toISOString(),
      })
      .execute()
    // The equipment now carries this check, so the general one stops.
    if (everyDays) await endPlans(ctx, branch.id, check)
  }
  await ctx.audit('compliance.equipment_saved', {
    entity: 'equipment',
    entityId: id,
    details: { ...values, kind: input.kind },
  })
  await ctx.live('compliance.checks', { branchId: branch.id })
  return { ok: true as const }
}

export async function addEquipmentEvent(
  ctx: Ctx,
  id: string,
  body: BodyOf<typeof complianceApi.addEquipmentEvent>,
) {
  const [equipment] = await listEquipment(ctx, id)
  if (!equipment) throw notFound('Equipment')
  await checkFiles(ctx, body.fileIds)
  if (body.onDate > today(ctx)) throw invalid('date_in_future', 'The date cannot be in the future')
  await ctx.tx
    .insertInto('compliance.equipmentEvent')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      equipmentId: id,
      kind: body.kind,
      onDate: body.onDate,
      note: body.note || null,
      fileIds: body.fileIds,
      costFils: body.costFils ?? null,
      daysOut: body.daysOut ?? null,
      recordedByName: ctx.actor.name,
      recordedAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('compliance.equipment_serviced', {
    entity: 'equipment',
    entityId: id,
    details: { kind: body.kind, onDate: body.onDate, costFils: body.costFils ?? 0 },
  })
  await ctx.live('compliance.checks')
  return { ok: true as const }
}

// ----- Schedules and limits -----

export async function listPlans(ctx: Ctx) {
  const names = await equipmentNames(ctx, ctx.branch)
  const rows = await plansOf(ctx, ctx.branch).where('endsAt', 'is', null).execute()
  return rows
    .map((p) => ({
      id: p.id,
      kind: p.kind as CheckKindKey,
      title: planTitle(p),
      equipmentName: p.equipmentId ? (names.get(p.equipmentId) ?? null) : null,
      times: p.times,
      days: p.days,
      everyDays: p.everyDays,
    }))
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.title.en.localeCompare(b.title.en))
}

export async function addPlan(ctx: Ctx, body: BodyOf<typeof complianceApi.addPlan>) {
  const branch = await currentBranch(ctx)
  const id = ctx.newId()
  await ctx.tx
    .insertInto('compliance.checkPlan')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: branch.id,
      kind: body.kind,
      key: `${body.kind}:${id}`,
      title: body.title,
      times: defaultTimes(body.kind, branch.venueTypes),
      days: body.weekly ? [0] : [],
      startsAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('compliance.check_added', { entity: 'check_plan', entityId: id, details: { ...body } })
  await ctx.live('compliance.checks')
  return { ok: true as const }
}

export async function savePlan(ctx: Ctx, id: string, body: BodyOf<typeof complianceApi.savePlan>) {
  const branch = await currentBranch(ctx)
  const plan = await plansOf(ctx, branch.id)
    .where('id', '=', id)
    .where('endsAt', 'is', null)
    .forUpdate()
    .executeTakeFirst()
  if (!plan) throw notFound('Check')
  const kind = plan.kind as CheckKindKey
  const rule = CHECK_RULES[kind]
  if (plan.everyDays) {
    if (!body.everyDays) throw invalid('interval_needed', 'Say every how many days')
    if (rule.everyDaysIsMax && rule.everyDays && body.everyDays > rule.everyDays) {
      throw invalid('looser_than_law', 'This cannot be done less often than the rule asks')
    }
  } else {
    // Service order: times before the closing hour are after midnight.
    const order = (t: string) => (Number(t.slice(0, 2)) < branch.closingHour ? `1${t}` : `0${t}`)
    body.times.sort((a, b) => order(a).localeCompare(order(b)))
    const wrong = timesProblem(kind, body.times)
    if (wrong === 'not_hourly') throw invalid('hourly_needed', 'Hot food is checked every hour')
    if (wrong === 'too_few')
      throw invalid('more_times_needed', 'Add more times: this is the least the rule allows')
  }
  await endPlans(ctx, branch.id, plan.key)
  await ctx.tx
    .insertInto('compliance.checkPlan')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: branch.id,
      kind: plan.kind,
      key: plan.key,
      equipmentId: plan.equipmentId,
      title: plan.title,
      titleAr: plan.titleAr,
      times: plan.everyDays ? [] : [...new Set(body.times)],
      days: plan.everyDays ? [] : body.days,
      everyDays: plan.everyDays ? body.everyDays : null,
      startsAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('compliance.check_changed', {
    entity: 'check_plan',
    entityId: id,
    details: { kind, ...body, before: { times: plan.times, everyDays: plan.everyDays } },
  })
  await ctx.live('compliance.checks')
  return { ok: true as const }
}

export async function endPlan(ctx: Ctx, id: string) {
  const plan = await plansOf(ctx, ctx.branch)
    .where('id', '=', id)
    .where('endsAt', 'is', null)
    .executeTakeFirst()
  if (!plan) throw notFound('Check')
  // Only the venue's own cleaning list can be shortened. The other checks are required.
  if (plan.kind !== 'cleaning')
    throw invalid('check_required', 'This check is required and cannot be stopped')
  await endPlans(ctx, ctx.branch, plan.key)
  await ctx.audit('compliance.check_stopped', {
    entity: 'check_plan',
    entityId: id,
    details: { key: plan.key },
  })
  await ctx.live('compliance.checks')
  return { ok: true as const }
}

const LIMITED = CHECK_KINDS.filter((k) => CHECK_RULES[k].reads === 'temperature' && k !== 'delivery')

export async function listLimits(ctx: Ctx) {
  const branch = await currentBranch(ctx)
  const ownOnes = await ownLimits(ctx, branch.id)
  return LIMITED.map((kind) => {
    const rule = CHECK_RULES[kind]
    return {
      kind,
      name: rule.name,
      legal: legalLimits(kind, branch.emirate),
      own: ownOnes[kind] ?? {},
      source: rule.source,
      confidence: rule.confidence,
    }
  })
}

export async function saveLimit(ctx: Ctx, body: Limits & { kind: CheckKindKey }) {
  const branch = await currentBranch(ctx)
  const { kind, ...wanted } = body
  if (!LIMITED.includes(kind)) throw invalid('no_limit', 'This check has no temperature limit')
  if (!isStricter(wanted, legalLimits(kind, branch.emirate))) {
    throw invalid('looser_than_law', 'A limit can only be stricter than the rule')
  }
  await ctx.lock(`compliance.limits:${branch.id}`)
  const all = { ...(await ownLimits(ctx, branch.id)), [kind]: wanted }
  await ctx.saveSetting(LIMITS_KEY, all, branch.id)
  await ctx.audit('compliance.limit_changed', { entity: 'branch', entityId: branch.id, details: { ...body } })
  await ctx.live('compliance.checks')
  return { ok: true as const }
}

// ----- Chemicals -----

export async function listChemicals(ctx: Ctx) {
  const rows = await ctx.tx
    .selectFrom('compliance.chemical')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .orderBy('name')
    .execute()
  return rows.map(({ id, name, usedFor, dilution, supplier, hazard, sdsFileId, active }) => ({
    id,
    name,
    usedFor,
    dilution,
    supplier,
    hazard,
    sdsFileId,
    active,
  }))
}

export async function saveChemical(ctx: Ctx, id: string, input: ChemicalInput) {
  await checkFiles(ctx, [input.sdsFileId])
  const existing = await ctx.tx
    .selectFrom('compliance.chemical')
    .select('branchId')
    .where('id', '=', id)
    .executeTakeFirst()
  if (existing && existing.branchId !== ctx.branch) throw notFound('Chemical')
  const values = {
    name: input.name,
    usedFor: input.usedFor || null,
    dilution: input.dilution || null,
    supplier: input.supplier || null,
    hazard: input.hazard || null,
    sdsFileId: input.sdsFileId ?? null,
    active: input.active ?? true,
  }
  await ctx.tx
    .insertInto('compliance.chemical')
    .values({ id, companyId: ctx.companyId, branchId: ctx.branch, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  await ctx.audit('compliance.chemical_saved', { entity: 'chemical', entityId: id, details: values })
  await ctx.live('compliance')
  return { ok: true as const }
}
