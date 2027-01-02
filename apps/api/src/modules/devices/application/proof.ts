import type { Ctx } from '../../../platform/context.ts'

/** When a real card machine of this branch last approved a sale, if one has. */
export async function lastApprovedSale(ctx: Ctx): Promise<string | null> {
  const row = await ctx.tx
    .selectFrom('devices.job')
    .innerJoin('devices.peripheral', 'devices.peripheral.id', 'devices.job.peripheralId')
    .select('devices.job.finishedAt')
    .where('devices.job.branchId', '=', ctx.branch)
    .where('devices.job.kind', '=', 'terminal_sale')
    .where('devices.job.outcome', '=', 'approved')
    .where('devices.peripheral.provider', '!=', 'test')
    .orderBy('devices.job.finishedAt', 'desc')
    .limit(1)
    .executeTakeFirst()
  return row?.finishedAt ?? null
}
