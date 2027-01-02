import type { PendingTerminalTask } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'

/* What staff still have to do by hand on a card terminal, until one of them says it is done. */

export async function terminalTasks(ctx: Ctx): Promise<PendingTerminalTask[]> {
  const rows = await ctx.tx
    .selectFrom('nightlife.terminalTask')
    .select(['id', 'action', 'name', 'amountFils', 'code'])
    .where('branchId', '=', ctx.branch)
    .where('doneAt', 'is', null)
    .orderBy('createdAt')
    .orderBy('id')
    .execute()
  return rows.map((r) => ({
    ...r,
    action: r.action as PendingTerminalTask['action'],
    amountFils: Number(r.amountFils),
  }))
}

export async function terminalTaskDone(ctx: Ctx, id: string): Promise<void> {
  const task = await ctx.tx
    .selectFrom('nightlife.terminalTask')
    .select(['name', 'action', 'amountFils', 'doneAt'])
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!task) throw notFound('Task')
  if (task.doneAt !== null) return
  await ctx.tx
    .updateTable('nightlife.terminalTask')
    .set({ doneAt: ctx.now.toISOString(), doneByName: ctx.actor.name })
    .where('id', '=', id)
    .execute()
  await ctx.audit('nightlife.terminal_done', {
    entity: 'terminalTask',
    entityId: id,
    details: { name: task.name, action: task.action, amountFils: Number(task.amountFils) },
  })
  await ctx.live('nightlife')
}
