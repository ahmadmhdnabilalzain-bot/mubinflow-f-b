import type { HaccpPlan, HaccpStep, HaccpStepInput as StepSchema } from '@mubinflow/contracts'
import { CHECK_RULES, haccpStarter, legalLimits } from '@mubinflow/uae-rules'
import { sql } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { currentBranch } from './shared.ts'

const stepsOf = async (ctx: Ctx): Promise<HaccpStep[]> => {
  const rows = await ctx.tx
    .selectFrom('compliance.haccpStep')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('removed', '=', false)
    .orderBy('position')
    .orderBy('id')
    .execute()
  return rows.map((r) => ({
    id: r.id,
    position: r.position,
    step: r.step,
    hazardKind: r.hazardKind as HaccpStep['hazardKind'],
    hazard: r.hazard,
    likelihood: r.likelihood,
    severity: r.severity,
    control: r.control,
    isCcp: r.isCcp,
    criticalLimit: r.criticalLimit,
    monitoring: r.monitoring,
    correctiveAction: r.correctiveAction,
    verification: r.verification,
  }))
}

/**
 * A hazard is analysed when somebody has judged how likely and how serious it is and said how it is controlled.
 * A critical control point also needs its limit, how it is watched and what is done when the limit is broken.
 */
const unfinished = (s: HaccpStep) =>
  s.likelihood === null ||
  s.severity === null ||
  !s.control ||
  (s.isCcp && (!s.criticalLimit || !s.monitoring || !s.correctiveAction))

const reviewsOf = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('compliance.haccpReview')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .orderBy('reviewedAt', 'desc')
    .orderBy('id', 'desc')
    .limit(20)
    .execute()

const asText = (steps: readonly HaccpStep[]) => JSON.stringify(steps.map((s) => Object.entries(s).sort()))

export async function haccpPlan(ctx: Ctx): Promise<HaccpPlan> {
  const steps = await stepsOf(ctx)
  const reviews = await reviewsOf(ctx)
  const last = reviews[0]
  return {
    steps,
    unfinished: steps.filter(unfinished).map((s) => s.id),
    reviews: reviews.map((r) => ({
      id: r.id,
      reviewedByName: r.reviewedByName,
      reviewedAt: r.reviewedAt,
      note: r.note,
    })),
    changed: !!last && asText(last.steps as HaccpStep[]) !== asText(steps),
  }
}

export async function saveHaccpStep(ctx: Ctx, id: string, input: z.output<typeof StepSchema>) {
  const branch = await currentBranch(ctx)
  const other = await ctx.tx
    .selectFrom('compliance.haccpStep')
    .select('branchId')
    .where('id', '=', id)
    .executeTakeFirst()
  if (other && other.branchId !== branch.id) throw notFound('Step')
  await ctx.tx
    .insertInto('compliance.haccpStep')
    .values({ id, companyId: ctx.companyId, branchId: branch.id, ...input })
    .onConflict((c) => c.column('id').doUpdateSet(input))
    .execute()
  await ctx.audit('compliance.haccp_changed', {
    entity: 'haccp_step',
    entityId: id,
    details: { step: input.step, removed: input.removed },
  })
  await ctx.live('compliance')
  return { ok: true as const }
}

/** The common steps, in the language of the person who asks. Only into an empty plan. */
export async function startHaccp(ctx: Ctx, language: 'en' | 'ar') {
  const branch = await currentBranch(ctx)
  await ctx.lock(`compliance.haccp:${branch.id}`)
  if ((await stepsOf(ctx)).length > 0) throw conflict('haccp_started', 'The plan already has steps')
  const starter = haccpStarter({
    chilledMaxTenthC: CHECK_RULES.fridge.maxTenthC as number,
    // "75 or hotter" is the cooking limit; the reheating one is written as above it.
    cookedMinTenthC: CHECK_RULES.cooking.minTenthC as number,
    hotMinTenthC: legalLimits('hot_holding', branch.emirate).minTenthC as number,
  })
  await ctx.tx
    .insertInto('compliance.haccpStep')
    .values(
      starter.map((s, position) => ({
        id: sql<string>`platform.stable_id('compliance.haccp_step', ${branch.id}::text, ${String(position)}::text)`,
        companyId: ctx.companyId,
        branchId: branch.id,
        position,
        step: s.step[language],
        hazardKind: s.hazardKind,
        hazard: s.hazard[language],
        control: s.control[language],
        isCcp: s.isCcp,
        criticalLimit: s.criticalLimit[language],
        monitoring: s.monitoring[language],
        correctiveAction: s.correctiveAction[language],
      })),
    )
    // Started once before and emptied: the same ids are there, removed.
    .onConflict((c) => c.column('id').doUpdateSet({ removed: false }))
    .execute()
  await ctx.audit('compliance.haccp_started', { entity: 'branch', entityId: branch.id })
  await ctx.live('compliance')
  return { ok: true as const }
}

export async function reviewHaccp(ctx: Ctx, note: string | null) {
  const branch = await currentBranch(ctx)
  await ctx.lock(`compliance.haccp:${branch.id}`)
  const steps = await stepsOf(ctx)
  if (steps.length === 0) throw invalid('haccp_empty', 'Add the steps of your process first')
  if (steps.some(unfinished)) {
    throw invalid('haccp_unfinished', 'Finish the analysis of every hazard first')
  }
  const id = ctx.newId()
  await ctx.tx
    .insertInto('compliance.haccpReview')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: branch.id,
      steps: json(steps),
      note,
      reviewedByName: ctx.actor.name,
      reviewedAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('compliance.haccp_reviewed', { entity: 'haccp_review', entityId: id })
  await ctx.live('compliance')
  return { ok: true as const }
}
