/**
 * "A rule changed" (E92). The seller writes it once, with its source and the day it starts; each branch it concerns is
 * shown what of its own it touches, and says that it has read it.
 */
import type { MyRule, RuleChange, RuleChangeInput } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { listBranches } from '../../identity/index.ts'
import { concerns } from '../domain/rule-change.ts'
import type { StaffCtx } from './staff-context.ts'

const toRule = (r: {
  id: string
  titleEn: string
  titleAr: string
  bodyEn: string
  bodyAr: string
  sourceUrl: string
  sourceDate: string
  startsOn: string
  emirates: string[]
  venueTypes: string[]
  areas: string[]
  publishedAt: string
  withdrawnAt: string | null
}) => ({
  ...r,
  emirates: r.emirates as RuleChange['emirates'],
  venueTypes: r.venueTypes as RuleChange['venueTypes'],
  areas: r.areas as RuleChange['areas'],
})

export async function listRules(staff: StaffCtx): Promise<RuleChange[]> {
  staff.require('customers_view')
  const rows = await staff.tx
    .selectFrom('operator.ruleChange')
    .selectAll()
    .orderBy('publishedAt', 'desc')
    .limit(100)
    .execute()
  const read = await staff.tx
    .selectFrom('operator.ruleRead')
    .select(['ruleId', sql<number>`count(*)::int`.as('count')])
    .groupBy('ruleId')
    .execute()
  const counts = new Map(read.map((r) => [r.ruleId, r.count]))
  return rows.map((r) => ({ ...toRule(r), readBy: counts.get(r.id) ?? 0 }))
}

export async function saveRule(staff: StaffCtx, id: string, input: RuleChangeInput): Promise<{ ok: true }> {
  staff.requireSeller('messages')
  if (!/^https:\/\//.test(input.sourceUrl))
    throw invalid('rule_source', 'Give the https address of the official source')
  const before = await staff.tx
    .selectFrom('operator.ruleChange')
    .select('id')
    .where('id', '=', id)
    .executeTakeFirst()
  const values = {
    titleEn: input.titleEn,
    titleAr: input.titleAr,
    bodyEn: input.bodyEn,
    bodyAr: input.bodyAr,
    sourceUrl: input.sourceUrl,
    sourceDate: input.sourceDate,
    startsOn: input.startsOn,
    emirates: input.emirates ?? [],
    venueTypes: input.venueTypes ?? [],
    areas: input.areas ?? [],
  }
  await staff.tx
    .insertInto('operator.ruleChange')
    .values({ id, publishedAt: staff.now.toISOString(), ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  // A changed text has to be read again.
  if (before) await staff.tx.deleteFrom('operator.ruleRead').where('ruleId', '=', id).execute()
  await staff.log('rule_saved', { details: { title: input.titleEn } })
  return { ok: true }
}

export async function withdrawRule(staff: StaffCtx, id: string): Promise<{ ok: true }> {
  staff.requireSeller('messages')
  const row = await staff.tx
    .updateTable('operator.ruleChange')
    .set({ withdrawnAt: staff.now.toISOString() })
    .where('id', '=', id)
    .where('withdrawnAt', 'is', null)
    .returning('id')
    .executeTakeFirst()
  if (!row) throw notFound('Rule')
  await staff.log('rule_withdrawn', { details: { id } })
  return { ok: true }
}

const standing = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('operator.ruleChange')
    .selectAll()
    .where('withdrawnAt', 'is', null)
    .orderBy('startsOn', 'desc')
    .orderBy('publishedAt', 'desc')
    .limit(100)
    .execute()

/** The rules that concern a branch of this company, each with those branches and whether they have read it. */
export async function myRules(ctx: Ctx): Promise<MyRule[]> {
  const branches = (await listBranches(ctx)).filter((b) => b.status !== 'closed')
  const read = await ctx.tx
    .selectFrom('operator.ruleRead')
    .select(['ruleId', 'branchId', 'byName', 'at'])
    .execute()
  return (await standing(ctx)).flatMap((row) => {
    const rule = toRule(row)
    const hit = branches.filter((b) => concerns(rule, b))
    if (hit.length === 0) return []
    return [
      {
        ...rule,
        branches: hit.map((b) => {
          const seen = read.find((r) => r.ruleId === row.id && r.branchId === b.id)
          return {
            branchId: b.id,
            name: b.name,
            nameAr: b.nameAr,
            readBy: seen?.byName ?? null,
            readAt: seen?.at ?? null,
          }
        }),
      },
    ]
  })
}

export async function confirmRule(ctx: Ctx, ruleId: string, branchId: string): Promise<void> {
  ctx.inBranch(branchId).require('identity.manage_company')
  const rule = (await myRules(ctx)).find((r) => r.id === ruleId)
  if (!rule?.branches.some((b) => b.branchId === branchId)) throw notFound('Rule')
  await ctx.tx
    .insertInto('operator.ruleRead')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId,
      ruleId,
      byName: ctx.actor.name,
      at: ctx.now.toISOString(),
    })
    .onConflict((c) => c.columns(['companyId', 'branchId', 'ruleId']).doNothing())
    .execute()
  await ctx.audit('operator.rule_read', {
    entity: 'rule',
    entityId: ruleId,
    details: { title: rule.titleEn },
  })
  await ctx.live('operator', { branchId: null })
}

/** Each morning: a rule nobody has read yet is said once, inside the app, to who may read it. */
export async function tellUnread(ctx: Ctx): Promise<void> {
  for (const rule of await myRules(ctx)) {
    if (rule.branches.every((b) => b.readAt !== null)) continue
    await ctx.notify({
      kind: 'operator.rule_changed',
      severity: 'warning',
      permission: 'identity.manage_company',
      params: { title: rule.titleEn },
      link: '/settings/rules',
      dedupeKey: `operator.rule:${rule.id}`,
    })
  }
}
