/** Companies with many branches: groups and their area managers, price roll-outs, franchise visits, stock side by side. */
import type { AuditQuestion, BranchGroup, FranchiseAudit, GroupStock, Rollout } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { archivePriceRule, itemIndex, savePriceRule } from '../../catalog/index.ts'
import { listBranches, listUsers, updateUser } from '../../identity/index.ts'
import { stockList, stockWorth, variance } from '../../stock/index.ts'

async function assertBranchIds(ctx: Ctx, ids: readonly string[]): Promise<void> {
  const known = new Set((await listBranches(ctx)).map((b) => b.id))
  if (ids.some((id) => !known.has(id))) throw notFound('Branch')
}

export async function listGroups(ctx: Ctx): Promise<BranchGroup[]> {
  return ctx.tx
    .selectFrom('segments.branchGroup')
    .select(['id', 'name', 'branchIds'])
    .orderBy('name')
    .execute()
}

export async function saveGroup(ctx: Ctx, id: string, input: { name: string; branchIds: string[] }) {
  await assertBranchIds(ctx, input.branchIds)
  const values = { name: input.name, branchIds: [...new Set(input.branchIds)] }
  await ctx.tx
    .insertInto('segments.branchGroup')
    .values({ id, companyId: ctx.companyId, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  await ctx.audit('segments.group_saved', {
    entity: 'branch_group',
    entityId: id,
    details: { name: input.name },
  })
  await ctx.live('segments', { id, branchId: null })
}

export async function removeGroup(ctx: Ctx, id: string): Promise<void> {
  await ctx.tx.deleteFrom('segments.branchGroup').where('id', '=', id).execute()
  await ctx.audit('segments.group_removed', { entity: 'branch_group', entityId: id })
  await ctx.live('segments', { id, branchId: null })
}

/** Gives the manager's role in every branch of the group. Roles elsewhere stay as they are. */
export async function setAreaManager(ctx: Ctx, groupId: string, userId: string): Promise<void> {
  ctx.require('identity.manage_users')
  const group = await ctx.tx
    .selectFrom('segments.branchGroup')
    .select(['name', 'branchIds'])
    .where('id', '=', groupId)
    .executeTakeFirst()
  if (!group) throw notFound('Group')
  const [user] = await listUsers(ctx, userId)
  if (!user) throw notFound('Person')
  const elsewhere = user.roles.filter((r) => r.branchId === null || !group.branchIds.includes(r.branchId))
  await updateUser(ctx, userId, {
    name: user.name,
    nameAr: user.nameAr,
    email: user.email,
    phone: user.phone,
    language: user.language,
    status: user.status,
    roles: [
      ...elsewhere,
      ...group.branchIds.map((branchId) => ({ branchId, builtinRole: 'manager' as const, roleId: null })),
    ],
  })
  await ctx.audit('segments.area_manager_set', {
    entity: 'branch_group',
    entityId: groupId,
    details: { name: user.name, group: group.name },
  })
}

const StoredPrice = z.object({ menuItemId: z.string(), priceFils: z.int(), ruleId: z.string().optional() })
const pricesOf = (value: unknown) => z.array(StoredPrice).parse(value)

const rolloutRows = (ctx: Ctx) => ctx.tx.selectFrom('segments.rollout').selectAll()

export async function listRollouts(ctx: Ctx): Promise<Rollout[]> {
  const rows = await rolloutRows(ctx).orderBy('startsOn', 'desc').orderBy('name').execute()
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    branchIds: r.branchIds,
    prices: pricesOf(r.prices).map(({ menuItemId, priceFils }) => ({ menuItemId, priceFils })),
    startsOn: r.startsOn,
    status: r.status as Rollout['status'],
  }))
}

export async function planRollout(
  ctx: Ctx,
  id: string,
  input: {
    name: string
    branchIds: string[]
    prices: { menuItemId: string; priceFils: number }[]
    startsOn: string
  },
): Promise<void> {
  await ctx.lock('segments.rollouts')
  await assertBranchIds(ctx, input.branchIds)
  const items = new Set((await itemIndex(ctx)).map((i) => i.id))
  if (input.prices.some((p) => !items.has(p.menuItemId))) throw notFound('Dish')
  const others = await rolloutRows(ctx)
    .where('status', 'in', ['planned', 'applied'])
    .where('id', '<>', id)
    .execute()
  // Two running changes of one dish in one branch would leave it to chance which price is charged.
  const clash = others.find(
    (o) =>
      o.branchIds.some((b) => input.branchIds.includes(b)) &&
      pricesOf(o.prices).some((p) => input.prices.some((n) => n.menuItemId === p.menuItemId)),
  )
  if (clash) {
    throw conflict('rollout_overlaps', 'End the earlier price change for these dishes first', {
      name: clash.name,
    })
  }
  const before = await rolloutRows(ctx).where('id', '=', id).executeTakeFirst()
  if (before && before.status !== 'planned') throw conflict('rollout_running', 'This change already runs')
  const values = {
    name: input.name,
    branchIds: input.branchIds,
    prices: json(input.prices),
    startsOn: input.startsOn,
  }
  await ctx.tx
    .insertInto('segments.rollout')
    .values({ id, companyId: ctx.companyId, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  await ctx.audit('segments.rollout_planned', {
    entity: 'rollout',
    entityId: id,
    details: { name: input.name, startsOn: input.startsOn },
  })
  await applyDueRollouts(ctx)
  await ctx.live('segments', { id, branchId: null })
}

/** Runs through the day: what is due gets its prices. */
export async function applyDueRollouts(ctx: Ctx): Promise<void> {
  const due = await rolloutRows(ctx)
    .where('status', '=', 'planned')
    .where('startsOn', '<=', localDate(ctx.now))
    .forUpdate()
    .skipLocked()
    .execute()
  for (const row of due) {
    const prices = pricesOf(row.prices).map((p) => ({ ...p, ruleId: ctx.newId() }))
    for (const price of prices) {
      await savePriceRule(ctx, price.ruleId, {
        name: row.name,
        itemIds: [price.menuItemId],
        sectionIds: [],
        itemTypes: [],
        branchIds: row.branchIds,
        channels: [],
        areaIds: null,
        guestTags: [],
        schedule: null,
        areaIds: [],
        guestTags: [],
        kind: 'fixed',
        value: price.priceFils,
        priority: 20,
      })
    }
    await ctx.tx
      .updateTable('segments.rollout')
      .set({ status: 'applied', appliedAt: ctx.now.toISOString(), prices: json(prices) })
      .where('id', '=', row.id)
      .execute()
    await ctx.audit('segments.rollout_applied', {
      entity: 'rollout',
      entityId: row.id,
      details: { name: row.name },
    })
    await ctx.live('segments', { id: row.id, branchId: null })
  }
}

export async function endRollout(ctx: Ctx, id: string): Promise<void> {
  await ctx.lock('segments.rollouts')
  const row = await rolloutRows(ctx).where('id', '=', id).forUpdate().executeTakeFirst()
  if (!row) throw notFound('Price change')
  if (row.status === 'ended' || row.status === 'cancelled') return
  if (row.status === 'applied') {
    for (const price of pricesOf(row.prices)) if (price.ruleId) await archivePriceRule(ctx, price.ruleId)
  }
  await ctx.tx
    .updateTable('segments.rollout')
    .set({ status: row.status === 'applied' ? 'ended' : 'cancelled' })
    .where('id', '=', id)
    .execute()
  await ctx.audit('segments.rollout_ended', { entity: 'rollout', entityId: id, details: { name: row.name } })
  await ctx.live('segments', { id, branchId: null })
}

const QUESTIONS = 'segments.audit_questions'
const Questions = z.array(z.object({ en: z.string(), ar: z.string() }))
const DEFAULT_QUESTIONS: AuditQuestion[] = [
  {
    en: 'Dishes are made to the recipe and look as in the menu',
    ar: 'الأطباق مطابقة للوصفة وتظهر كما في القائمة',
  },
  { en: 'Menu and prices shown are the current ones', ar: 'القائمة والأسعار المعروضة هي الحالية' },
  { en: 'Temperature and cleaning records are up to date', ar: 'سجلات الحرارة والنظافة محدّثة' },
  { en: 'Licences, permits and health cards are valid', ar: 'الرخص والتصاريح والبطاقات الصحية سارية' },
  { en: 'Staff wear the uniform and greet guests', ar: 'الموظفون بالزي الموحّد ويرحّبون بالضيوف' },
  { en: 'Signs, tables and toilets are in good order', ar: 'اللافتات والطاولات ودورات المياه بحالة جيدة' },
  { en: 'Only approved suppliers are used', ar: 'الشراء من الموردين المعتمدين فقط' },
  { en: 'The till is used for every sale', ar: 'كل عملية بيع تُسجَّل على نقطة البيع' },
]

export const auditQuestions = (ctx: Ctx) => ctx.setting(QUESTIONS, Questions, DEFAULT_QUESTIONS)

export async function saveAuditQuestions(ctx: Ctx, questions: AuditQuestion[]): Promise<void> {
  await ctx.saveSetting(QUESTIONS, questions, null)
  await ctx.audit('segments.audit_questions_set', { entity: 'company', entityId: ctx.companyId })
}

export async function listAudits(ctx: Ctx): Promise<FranchiseAudit[]> {
  const rows = await ctx.tx
    .selectFrom('segments.franchiseAudit')
    .selectAll()
    .orderBy('visitedOn', 'desc')
    .orderBy('at', 'desc')
    .execute()
  return rows.map((r) => ({
    id: r.id,
    branchId: r.forBranchId,
    visitedOn: r.visitedOn,
    byName: r.byName,
    answers: r.answers as FranchiseAudit['answers'],
    scoreBp: r.scoreBp,
    note: r.note,
  }))
}

export async function addAudit(
  ctx: Ctx,
  id: string,
  input: {
    branchId: string
    visitedOn: string
    answers: FranchiseAudit['answers']
    note?: string | null | undefined
  },
): Promise<void> {
  await assertBranchIds(ctx, [input.branchId])
  const met = input.answers.filter((a) => a.ok).length
  await ctx.tx
    .insertInto('segments.franchiseAudit')
    .values({
      id,
      companyId: ctx.companyId,
      forBranchId: input.branchId,
      visitedOn: input.visitedOn,
      byName: ctx.actor.name,
      answers: json(input.answers),
      scoreBp: Math.round((met * 10_000) / input.answers.length),
      note: input.note || null,
      at: ctx.now.toISOString(),
    })
    .onConflict((c) => c.doNothing())
    .execute()
  await ctx.audit('segments.franchise_visited', {
    entity: 'branch',
    entityId: input.branchId,
    details: { day: input.visitedOn, met, of: input.answers.length },
  })
  await ctx.live('segments', { id, branchId: null })
}

export async function stockAcross(ctx: Ctx, period: { from: string; to: string }): Promise<GroupStock> {
  const branches: GroupStock['branches'] = []
  const ingredients = new Map<string, GroupStock['ingredients'][number]>()
  for (const branch of await listBranches(ctx)) {
    const here = ctx.inBranch(branch.id)
    const { missingFils, wasteFils, counts } = await variance(here, period)
    branches.push({ branchId: branch.id, worthFils: await stockWorth(here), missingFils, wasteFils, counts })
    for (const row of await stockList(here)) {
      if (row.onHandQty === 0 && !row.low) continue
      const found = ingredients.get(row.id) ?? {
        ingredientId: row.id,
        name: row.name,
        nameAr: row.nameAr,
        baseUnit: row.baseUnit,
        onHand: [],
      }
      found.onHand.push({ branchId: branch.id, qty: row.onHandQty, low: row.low })
      ingredients.set(row.id, found)
    }
  }
  return { branches, ingredients: [...ingredients.values()].sort((a, b) => a.name.localeCompare(b.name)) }
}
