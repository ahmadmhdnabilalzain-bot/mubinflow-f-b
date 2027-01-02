import type { Display, DisplaySnapshot } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { getCompany, getDevice, listDevices } from '../../identity/index.ts'
import { isPractising } from '../../ordering/index.ts'

async function till(ctx: Ctx, id: string) {
  const device = await getDevice(ctx, id)
  if (device?.kind !== 'till' || device.branchId !== ctx.branch) throw notFound('Till')
  return device
}

export async function showOnDisplay(ctx: Ctx, tillId: string, snapshot: DisplaySnapshot) {
  await till(ctx, tillId)
  snapshot = { ...snapshot, practice: await isPractising(ctx) }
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
  const company = await getCompany(ctx)
  return { ...snapshot, venueName: company.name, venueNameAr: company.legalNameAr }
}

/** Only while the question is on the screen, and never more than the bill itself. */
export async function chooseTip(ctx: Ctx, tillId: string, tipFils: number) {
  await till(ctx, tillId)
  const row = await ctx.tx
    .selectFrom('devices.display')
    .select('snapshot')
    .where('id', '=', tillId)
    .forUpdate()
    .executeTakeFirst()
  const snapshot = row?.snapshot as DisplaySnapshot | undefined
  if (snapshot?.mode !== 'tip' || tipFils > snapshot.totalFils) {
    throw conflict('tip_not_asked', 'No tip is being asked for')
  }
  await ctx.tx
    .updateTable('devices.display')
    .set({ snapshot: json({ ...snapshot, tipFils }) })
    .where('id', '=', tillId)
    .execute()
  await ctx.live('display', { id: tillId })
  return { ok: true as const }
}

export const displayTills = async (ctx: Ctx) =>
  (await listDevices(ctx))
    .filter((d) => d.kind === 'till' && d.pairedAt)
    .map(({ id, name }) => ({ id, name }))
