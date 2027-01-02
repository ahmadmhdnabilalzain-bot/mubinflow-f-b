import type { Occasion } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import type { Row } from '../infrastructure/mapping.ts'
import { getRow, lockBook } from './booking.ts'
import { loadRules } from './rules.ts'

/** What the venue gets ready for an occasion. */
export async function tasksFor(ctx: Ctx, occasion: string | null): Promise<string[]> {
  if (!occasion) return []
  return (await loadRules(ctx)).occasionTasks.find((o) => o.occasion === occasion)?.tasks ?? []
}

/** The occasions the venue gets something ready for, offered to guests while booking. */
export async function offeredOccasions(ctx: Ctx): Promise<Occasion[]> {
  return (await loadRules(ctx)).occasionTasks.filter((o) => o.tasks.length > 0).map((o) => o.occasion)
}

export async function occasionList(ctx: Ctx, id: string) {
  const row = await getRow(ctx, id)
  const done = new Set(row.occasionDone)
  return { tasks: (await tasksFor(ctx, row.occasion)).map((task) => ({ task, done: done.has(task) })) }
}

export async function tickTask(ctx: Ctx, id: string, task: string, done: boolean) {
  await lockBook(ctx)
  const row = await getRow(ctx, id)
  if (!(await tasksFor(ctx, row.occasion)).includes(task)) {
    throw invalid('unknown_task', 'That task is not on the list any more')
  }
  const now = new Set(row.occasionDone)
  if (done) now.add(task)
  else now.delete(task)
  await ctx.tx
    .updateTable('reservations.reservation')
    .set({ occasionDone: [...now] })
    .where('id', '=', id)
    .execute()
  await ctx.audit('reservations.task_ticked', {
    entity: 'reservation',
    entityId: id,
    details: { task, done },
  })
  await ctx.live('reservations', { id })
  return occasionList(ctx, id)
}

/** A guest booked an occasion themselves: somebody has to get it ready. */
export async function tellOccasion(ctx: Ctx, row: Row): Promise<void> {
  if ((await tasksFor(ctx, row.occasion)).length === 0) return
  await ctx.notify({
    kind: 'reservations.occasion',
    severity: 'info',
    permission: 'reservations.manage',
    params: { name: row.name },
    link: `/host?date=${row.businessDay}`,
    dedupeKey: `reservations.occasion:${row.id}`,
  })
}
