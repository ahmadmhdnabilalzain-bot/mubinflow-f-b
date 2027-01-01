import type { BodyOf, floorApi, QueryOf, Sections } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { listNames } from '../../identity/index.ts'
import { listTables } from './tables.ts'

type When = QueryOf<typeof floorApi.getSections>

function liveSections(ctx: Ctx) {
  return ctx.tx.selectFrom('floor.section').where('branchId', '=', ctx.branch).where('archivedAt', 'is', null)
}

export async function getSections(ctx: Ctx, when: When): Promise<Sections> {
  const sections = await liveSections(ctx).select(['id', 'name', 'tableIds']).orderBy('id').execute()
  const assigned = await ctx.tx
    .selectFrom('floor.sectionAssignment')
    .select(['sectionId', 'userId'])
    .where('branchId', '=', ctx.branch)
    .where('day', '=', when.day)
    .where('shift', '=', when.shift)
    .execute()
  const tables = new Set((await listTables(ctx)).map((t) => t.id))
  const taken = new Set(assigned.map((a) => a.userId))
  const mayAssign = ctx.can('floor.assign_sections')
  const staff = (await listNames(ctx)).filter((p) => taken.has(p.id) || (mayAssign && p.active))
  return {
    sections: sections.map((s) => ({
      ...s,
      tableIds: s.tableIds.filter((id) => tables.has(id)),
      userId: assigned.find((a) => a.sectionId === s.id)?.userId ?? null,
    })),
    staff,
  }
}

export async function saveSection(ctx: Ctx, id: string, input: BodyOf<typeof floorApi.saveSection>) {
  await ctx.lock(`floor:${ctx.branch}`)
  const tables = new Set((await listTables(ctx)).map((t) => t.id))
  if (input.tableIds.some((t) => !tables.has(t))) {
    throw invalid('unknown_table', 'A table does not exist in this branch')
  }
  const values = { name: input.name, tableIds: [...new Set(input.tableIds)] }
  await ctx.tx
    .insertInto('floor.section')
    .values({ id, companyId: ctx.companyId, branchId: ctx.branch, ...values })
    .onConflict((c) => c.column('id').doNothing())
    .execute()
  const row = await liveSections(ctx).select('id').where('id', '=', id).executeTakeFirst()
  if (row) await ctx.tx.updateTable('floor.section').set(values).where('id', '=', id).execute()
  if (!row) throw notFound('Section')
  // A table is served by one section, so it leaves the others.
  const others = await liveSections(ctx).select(['id', 'tableIds']).where('id', '!=', id).execute()
  for (const other of others) {
    const left = other.tableIds.filter((t) => !values.tableIds.includes(t))
    if (left.length !== other.tableIds.length) {
      await ctx.tx.updateTable('floor.section').set({ tableIds: left }).where('id', '=', other.id).execute()
    }
  }
  await ctx.live('floor', { id })
  return { ok: true as const }
}

export async function removeSection(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .updateTable('floor.section')
    .set({ archivedAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .returning('id')
    .executeTakeFirst()
  if (!row) throw notFound('Section')
  await ctx.live('floor', { id })
  return { ok: true as const }
}

async function assign(ctx: Ctx, sectionId: string, when: When, userId: string | null) {
  await ctx.tx
    .insertInto('floor.sectionAssignment')
    .values({ id: ctx.newId(), companyId: ctx.companyId, branchId: ctx.branch, sectionId, ...when, userId })
    .onConflict((c) => c.columns(['companyId', 'sectionId', 'day', 'shift']).doUpdateSet({ userId }))
    .execute()
}

export async function assignSection(ctx: Ctx, id: string, input: BodyOf<typeof floorApi.assignSection>) {
  const { userId, ...when } = input
  const section = await liveSections(ctx).select('name').where('id', '=', id).executeTakeFirst()
  if (!section) throw notFound('Section')
  if (userId && !(await listNames(ctx)).some((p) => p.id === userId && p.active)) throw notFound('Person')
  await assign(ctx, id, when, userId)
  await ctx.audit('floor.section_assigned', {
    entity: 'section',
    entityId: id,
    details: { ...when, userId, section: section.name },
  })
  await ctx.live('floor', { id })
  return { ok: true as const }
}

/** Fills the empty sections with whoever had them the last time this shift was planned. */
export async function repeatSections(ctx: Ctx, when: When) {
  const now = await getSections(ctx, when)
  const active = new Set(now.staff.filter((p) => p.active).map((p) => p.id))
  let filled = 0
  for (const section of now.sections.filter((s) => !s.userId)) {
    const last = await ctx.tx
      .selectFrom('floor.sectionAssignment')
      .select('userId')
      .where('sectionId', '=', section.id)
      .where('shift', '=', when.shift)
      .where('day', '<', when.day)
      .where('userId', 'is not', null)
      .orderBy('day', 'desc')
      .limit(1)
      .executeTakeFirst()
    if (!last?.userId || !active.has(last.userId)) continue
    await assign(ctx, section.id, when, last.userId)
    filled += 1
  }
  if (filled) await ctx.live('floor')
  return { filled }
}
