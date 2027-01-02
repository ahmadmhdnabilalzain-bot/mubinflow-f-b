import type { OilCollection, OilCollectionInput } from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { protectFile } from '../../../platform/files.ts'
import { checkFiles, today } from './shared.ts'

export async function addOilCollection(ctx: Ctx, input: z.output<typeof OilCollectionInput>) {
  if (input.collectedOn > today(ctx)) throw invalid('date_ahead', 'This day has not come yet')
  await checkFiles(ctx, input.fileIds)
  for (const fileId of input.fileIds) await protectFile(ctx, fileId, 'compliance.view')
  const id = ctx.newId()
  await ctx.tx
    .insertInto('compliance.oilCollection')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      collectedOn: input.collectedOn,
      litresMilli: input.litresMilli,
      manifestNo: input.manifestNo,
      collector: input.collector,
      note: input.note || null,
      fileIds: input.fileIds,
      recordedByName: ctx.actor.name,
      recordedAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('compliance.oil_collected', {
    entity: 'branch',
    entityId: ctx.branch,
    details: { manifest: input.manifestNo },
  })
  await ctx.live('compliance')
  return { id }
}

export async function oilCollections(
  ctx: Ctx,
  period?: { from: string; to: string },
): Promise<OilCollection[]> {
  let query = ctx.tx.selectFrom('compliance.oilCollection').selectAll().where('branchId', '=', ctx.branch)
  if (period) query = query.where('collectedOn', '>=', period.from).where('collectedOn', '<=', period.to)
  const rows = await query.orderBy('collectedOn', 'desc').orderBy('id', 'desc').limit(1000).execute()
  return rows.map((r) => ({
    id: r.id,
    collectedOn: r.collectedOn,
    litresMilli: Number(r.litresMilli),
    manifestNo: r.manifestNo,
    collector: r.collector,
    note: r.note,
    fileIds: r.fileIds,
    recordedByName: r.recordedByName,
  }))
}
