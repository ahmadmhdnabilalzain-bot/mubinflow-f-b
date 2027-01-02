import type { Complaint, ComplaintInput, ComplaintState } from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { protectFile } from '../../../platform/files.ts'
import { account } from './shared.ts'

export async function complaints(ctx: Ctx): Promise<Complaint[]> {
  const rows = await ctx.tx
    .selectFrom('channels.complaint as c')
    .innerJoin('channels.app as a', 'a.id', 'c.appId')
    .selectAll('c')
    .select('a.name as appName')
    .where('c.branchId', '=', ctx.branch)
    .orderBy('c.loggedAt', 'desc')
    .limit(500)
    .execute()
  return rows.map((r) => ({
    id: r.id,
    appId: r.appId,
    appName: r.appName,
    code: r.code,
    what: r.what,
    amountFils: r.amountFils,
    fileId: r.fileId,
    state: r.state as ComplaintState,
    loggedBy: r.loggedBy,
    loggedAt: r.loggedAt,
  }))
}

export async function saveComplaint(
  ctx: Ctx,
  id: string,
  input: z.output<typeof ComplaintInput>,
): Promise<void> {
  const app = await account(ctx, input.appId)
  // A picture of a guest's order may show who they are.
  if (input.fileId) await protectFile(ctx, input.fileId, 'channels.work_orders')
  const values = {
    appId: input.appId,
    code: input.code,
    what: input.what,
    amountFils: input.amountFils,
    fileId: input.fileId,
    state: input.state,
  }
  await ctx.tx
    .insertInto('channels.complaint')
    .values({
      ...values,
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      loggedBy: ctx.actor.name,
      loggedAt: ctx.now.toISOString(),
    })
    .onConflict((c) =>
      c.column('id').doUpdateSet(values).where('channels.complaint.branchId', '=', ctx.branch),
    )
    .execute()
  await ctx.audit('channels.complaint_saved', {
    entity: 'complaint',
    entityId: id,
    details: { app: app.name, code: input.code, state: input.state },
  })
  await ctx.live('channels')
}
