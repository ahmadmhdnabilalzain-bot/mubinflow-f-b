import type { Checklist, ChecklistInput, Job, TaskList } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { protectFile } from '../../../platform/files.ts'
import { today } from './attendance.ts'
import { myStaff } from './common.ts'

const lists = (ctx: Ctx, branchId: string) =>
  ctx.tx
    .selectFrom('people.checklist')
    .selectAll()
    .where('branchId', '=', branchId)
    .orderBy('moment', 'desc')
    .orderBy('name')
    .execute()

const items = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('people.checklistItem')
    .selectAll()
    .where('removedAt', 'is', null)
    .orderBy('position')
    .execute()

export async function listChecklists(ctx: Ctx): Promise<Checklist[]> {
  const all = await items(ctx)
  return (await lists(ctx, ctx.branch)).map((l) => ({
    id: l.id,
    branchId: l.branchId,
    name: l.name,
    nameAr: l.nameAr,
    moment: l.moment as Checklist['moment'],
    job: l.job as Job | null,
    active: l.active,
    items: all
      .filter((i) => i.checklistId === l.id)
      .map((i) => ({ id: i.id, title: i.title, titleAr: i.titleAr, photoRequired: i.photoRequired })),
  }))
}

export async function saveChecklist(ctx: Ctx, id: string, input: ChecklistInput) {
  const before = await ctx.tx
    .selectFrom('people.checklist')
    .select('branchId')
    .where('id', '=', id)
    .executeTakeFirst()
  if (before && before.branchId !== ctx.branch) throw notFound('Checklist')
  const values = {
    name: input.name,
    nameAr: input.nameAr || null,
    moment: input.moment,
    job: input.job,
    active: input.active,
  }
  await ctx.tx
    .insertInto('people.checklist')
    .values({ id, companyId: ctx.companyId, branchId: ctx.branch, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  await ctx.tx
    .updateTable('people.checklistItem')
    .set({ removedAt: ctx.now.toISOString() })
    .where('checklistId', '=', id)
    .where('removedAt', 'is', null)
    .execute()
  for (const [position, item] of input.items.entries()) {
    const row = {
      title: item.title,
      titleAr: item.titleAr || null,
      photoRequired: item.photoRequired,
      position,
      removedAt: null,
    }
    const saved = await ctx.tx
      .insertInto('people.checklistItem')
      .values({ id: item.id, companyId: ctx.companyId, checklistId: id, ...row })
      .onConflict((c) => c.column('id').doUpdateSet(row).where('people.checklistItem.checklistId', '=', id))
      .returning('id')
      .executeTakeFirst()
    if (!saved) throw notFound('Task')
  }
  await ctx.audit('people.checklist_saved', {
    entity: 'checklist',
    entityId: id,
    details: { name: input.name },
  })
  await ctx.live('people.tasks')
  return { ok: true as const }
}

/** Today's lists of the branch. Staff see their job's; whoever manages tasks sees all. */
export async function tasks(ctx: Ctx, forBranch: string = ctx.branch) {
  const day = await today(ctx)
  const me = await myStaff(ctx)
  const manager = ctx.can('people.manage_tasks')
  const visible = (await lists(ctx, forBranch)).filter(
    (l) => l.active && (manager || l.job === null || l.job === me?.job),
  )
  const all = await items(ctx)
  const ticks = await ctx.tx
    .selectFrom('people.tick')
    .selectAll()
    .where('branchId', '=', forBranch)
    .where('day', '=', day)
    .execute()
  const out: TaskList[] = visible.map((l) => ({
    id: l.id,
    name: l.name,
    nameAr: l.nameAr,
    moment: l.moment as TaskList['moment'],
    job: l.job as Job | null,
    items: all
      .filter((i) => i.checklistId === l.id)
      .map((i) => {
        const tick = ticks.find((t) => t.itemId === i.id)
        return {
          id: i.id,
          title: i.title,
          titleAr: i.titleAr,
          photoRequired: i.photoRequired,
          done: tick ? { by: tick.userName, at: tick.at, photoFileId: tick.photoFileId } : null,
        }
      }),
  }))
  return { day, lists: out }
}

async function branchItem(ctx: Ctx, itemId: string) {
  const item = await ctx.tx
    .selectFrom('people.checklistItem as i')
    .innerJoin('people.checklist as l', 'l.id', 'i.checklistId')
    .select(['i.id', 'i.photoRequired', 'l.branchId', 'l.job'])
    .where('i.id', '=', itemId)
    .where('i.removedAt', 'is', null)
    .executeTakeFirst()
  if (!item || item.branchId !== ctx.branch) throw notFound('Task')
  if (item.job && !ctx.can('people.manage_tasks') && (await myStaff(ctx))?.job !== item.job)
    throw notFound('Task')
  return item
}

export async function tick(ctx: Ctx, itemId: string, photoFileId: string | null) {
  const item = await branchItem(ctx, itemId)
  if (item.photoRequired && !photoFileId) throw invalid('photo_needed', 'This task needs a photo')
  if (photoFileId) {
    const file = await ctx.tx
      .selectFrom('platform.file')
      .select('mime')
      .where('id', '=', photoFileId)
      .executeTakeFirst()
    if (!file?.mime.startsWith('image/')) throw notFound('Photo')
    // Who checks the work may see it. It can show colleagues and guests.
    await protectFile(ctx, photoFileId, 'people.manage_tasks')
  }
  await ctx.tx
    .insertInto('people.tick')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      itemId,
      day: await today(ctx),
      userId: ctx.actor.id as string,
      userName: ctx.actor.name,
      at: ctx.now.toISOString(),
      photoFileId,
    })
    // The first tick stands when two people tick at once.
    .onConflict((c) => c.columns(['companyId', 'branchId', 'itemId', 'day']).doNothing())
    .execute()
  await ctx.live('people.tasks')
  return { ok: true as const }
}

export async function untick(ctx: Ctx, itemId: string) {
  await branchItem(ctx, itemId)
  let query = ctx.tx
    .deleteFrom('people.tick')
    .where('itemId', '=', itemId)
    .where('day', '=', await today(ctx))
  if (!ctx.can('people.manage_tasks')) query = query.where('userId', '=', ctx.actor.id)
  const removed = await query.returning('userName').executeTakeFirst()
  if (!removed) throw notFound('Tick')
  await ctx.audit('people.tick_removed', {
    entity: 'task',
    entityId: itemId,
    details: { name: removed.userName },
  })
  await ctx.live('people.tasks')
  return { ok: true as const }
}
