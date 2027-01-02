import type { Branch } from '@mubinflow/contracts'
import {
  type ActivityQuestion,
  type BranchProfile,
  CHECK_RULES,
  cleaningTasksFor,
  defaultAnswers,
  defaultTimes,
  REQUIREMENTS,
  requirementsFor,
} from '@mubinflow/uae-rules'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { getBranch } from '../../identity/index.ts'
import { today } from './shared.ts'

/** The same on every server, so that the same thing made twice becomes one row. */
export const idOf = (ctx: Ctx, ...parts: string[]) =>
  sql<string>`platform.stable_id(${sql.join([ctx.companyId, ...parts].map((p) => sql`${p}::text`))})`

export async function storedAnswers(ctx: Ctx, branchId: string) {
  const row = await ctx.tx
    .selectFrom('compliance.profile')
    .select(['answers', 'answered'])
    .where('branchId', '=', branchId)
    .executeTakeFirst()
  return row
    ? { answers: row.answers as Partial<Record<ActivityQuestion, boolean>>, answered: row.answered }
    : null
}

export function profileOf(
  branch: Branch,
  answers: Partial<Record<ActivityQuestion, boolean>>,
): BranchProfile {
  return {
    emirate: branch.emirate,
    zone: branch.zone,
    venueTypes: branch.venueTypes,
    insideHotel: branch.insideHotel,
    alcoholLicensed: branch.alcoholLicensed,
    shishaLicensed: branch.shishaLicensed,
    answers: { ...defaultAnswers(branch.venueTypes), ...answers },
  }
}

/**
 * Makes the branch's list of licences and checks from the branch record and its answers.
 * Safe to run again: nothing is added twice, and what no longer applies is hidden with its history kept.
 */
export async function setUpCompliance(
  ctx: Ctx,
  branchId: string,
  answers: Partial<Record<ActivityQuestion, boolean>> = {},
): Promise<{ added: number; removed: number }> {
  await ctx.lock(`compliance.setup:${branchId}`)
  const branch = await getBranch(ctx, branchId)
  const stored = await storedAnswers(ctx, branchId)
  const merged = { ...stored?.answers, ...answers }
  const answered = (stored?.answered ?? false) || Object.keys(answers).length > 0
  await ctx.tx
    .insertInto('compliance.profile')
    .values({
      id: idOf(ctx, branchId, 'profile'),
      companyId: ctx.companyId,
      branchId,
      answers: json(merged),
      answered,
    })
    .onConflict((c) => c.columns(['companyId', 'branchId']).doUpdateSet({ answers: json(merged), answered }))
    .execute()

  const profile = profileOf(branch, merged)
  const day = today(ctx)
  const wanted = requirementsFor(profile, day)
  const wantedKeys = new Set(wanted.map((r) => r.key))
  const items = await ctx.tx
    .selectFrom('compliance.item')
    .select(['id', 'ruleKey', 'holder', 'holderName', 'applies'])
    .where('branchId', '=', branchId)
    .where('ruleKey', 'is not', null)
    .execute()
  const have = new Set(items.filter((i) => i.holderName === '').map((i) => i.ruleKey))
  const added = wanted.filter((r) => r.holder === 'branch' && !have.has(r.key))
  if (added.length > 0) {
    await ctx.tx
      .insertInto('compliance.item')
      .values(
        added.map((r) => ({
          id: idOf(ctx, branchId, 'item', r.key),
          companyId: ctx.companyId,
          branchId,
          ruleKey: r.key,
          essential: r.essential ?? false,
          leadDays: r.leadDays,
        })),
      )
      .execute()
  }
  let removed = 0
  for (const item of items) {
    // Rules that were taken out of the rule book are left as they are.
    if (!REQUIREMENTS.some((r) => r.key === item.ruleKey)) continue
    const applies = wantedKeys.has(item.ruleKey ?? '')
    if (applies === item.applies) continue
    if (!applies) removed += 1
    await ctx.tx.updateTable('compliance.item').set({ applies }).where('id', '=', item.id).execute()
  }
  await planRoutineChecks(ctx, branch)
  if (added.length > 0 || removed > 0) {
    await ctx.audit('compliance.list_updated', {
      entity: 'branch',
      entityId: branchId,
      details: { added: added.map((r) => r.key), removed },
    })
    await ctx.live('compliance', { branchId })
  }
  return { added: added.length, removed }
}

/** The checks every venue does, with times for its kind. A check the owner stopped is not brought back. */
async function planRoutineChecks(ctx: Ctx, branch: Branch): Promise<void> {
  const venues = branch.venueTypes
  const cleaning = cleaningTasksFor(venues).map((task) => ({
    kind: 'cleaning' as const,
    key: `cleaning:${task.key}`,
    title: task.name.en,
    titleAr: task.name.ar,
    times: task.key === 'opening' ? defaultTimes('allergen', venues) : defaultTimes('cleaning', venues),
    days: task.weekly ? [0] : [],
    everyDays: null,
  }))
  const routine = (
    [
      'staff_health',
      'allergen',
      'pest',
      'water_tank',
      'water_tank_inspection',
      'grease_trap',
      'calibration',
    ] as const
  ).map((kind) => {
    const everyDays = CHECK_RULES[kind].everyDays ?? null
    return {
      kind,
      key: kind as string,
      title: null,
      titleAr: null,
      times: everyDays ? [] : defaultTimes(kind, venues),
      days: [] as number[],
      everyDays,
    }
  })
  const existing = await ctx.tx
    .selectFrom('compliance.checkPlan')
    .select('key')
    .where('branchId', '=', branch.id)
    .execute()
  const known = new Set(existing.map((p) => p.key))
  const missing = [...cleaning, ...routine].filter((p) => !known.has(p.key))
  if (missing.length === 0) return
  await ctx.tx
    .insertInto('compliance.checkPlan')
    .values(
      missing.map((p) => ({
        id: idOf(ctx, branch.id, 'plan', p.key),
        companyId: ctx.companyId,
        branchId: branch.id,
        startsAt: ctx.now.toISOString(),
        ...p,
      })),
    )
    .execute()
}
