import type { Display, DisplaySnapshot } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { notFound } from '../../../platform/errors.ts'
import { getBranch, getCompany, getDevice, listDevices } from '../../identity/index.ts'

async function till(ctx: Ctx, id: string) {
  const device = await getDevice(ctx, id)
  if (device?.kind !== 'till' || device.branchId !== ctx.branch) throw notFound('Till')
  return device
}

export async function showOnDisplay(ctx: Ctx, tillId: string, snapshot: DisplaySnapshot) {
  await till(ctx, tillId)
  await ctx.tx
    .insertInto('devices.display')
    .values({ id: tillId, companyId: ctx.companyId, branchId: ctx.branch, snapshot: json(snapshot) })
    .onConflict((c) => c.column('id').doUpdateSet({ snapshot: json(snapshot) }))
    .execute()
  await ctx.live('display', { id: tillId })
  return { ok: true as const }
}

export async function display(ctx: Ctx, tillId: string): Promise<Display> {
  await till(ctx, tillId)
  const row = await ctx.tx
    .selectFrom('devices.display')
    .select('snapshot')
    .where('id', '=', tillId)
    .executeTakeFirst()
  const snapshot = (row?.snapshot as DisplaySnapshot | undefined) ?? { mode: 'idle', lines: [], totalFils: 0 }
  const [company, branch] = [await getCompany(ctx), await getBranch(ctx)]
  return { ...snapshot, venueName: company.name, venueNameAr: branch.nameAr }
}

export const displayTills = async (ctx: Ctx) =>
  (await listDevices(ctx))
    .filter((d) => d.kind === 'till' && d.pairedAt)
    .map(({ id, name }) => ({ id, name }))
