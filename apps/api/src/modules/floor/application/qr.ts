import type { QrCard } from '@mubinflow/contracts'
import { Ctx } from '../../../platform/context.ts'
import { type Tx, withSystem } from '../../../platform/db.ts'
import { notFound } from '../../../platform/errors.ts'
import type { Services } from '../../../platform/services.ts'
import { newTableCode } from './editing.ts'
import { endVisits } from './visits.ts'

async function cards(ctx: Ctx, id?: string): Promise<QrCard[]> {
  let query = ctx.tx
    .selectFrom('floor.diningTable as t')
    .innerJoin('floor.area as a', 'a.id', 't.areaId')
    .select(['t.id', 't.name', 't.kind', 't.qrToken', 'a.name as areaName', 'a.nameAr as areaNameAr'])
    .where('t.branchId', '=', ctx.branch)
    .where('t.archivedAt', 'is', null)
    .orderBy('a.position')
    .orderBy((eb) => eb.fn<number>('length', ['t.name']))
    .orderBy('t.name')
  if (id) query = query.where('t.id', '=', id)
  const rows = await query.execute()
  return rows.map((r) => ({
    tableId: r.id,
    name: r.name,
    kind: r.kind as QrCard['kind'],
    areaName: r.areaName,
    areaNameAr: r.areaNameAr,
    url: `${ctx.services.guestUrl()}/t/${r.qrToken}`,
  }))
}

export const qrCards = (ctx: Ctx) => cards(ctx)

/** For a lost or copied card: the old code stops working at once. */
export async function replaceCode(ctx: Ctx, id: string, endOpen: boolean): Promise<QrCard> {
  const row = await ctx.tx
    .updateTable('floor.diningTable')
    .set({ qrToken: newTableCode() })
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .where('archivedAt', 'is', null)
    .returning('name')
    .executeTakeFirst()
  if (!row) throw notFound('Table')
  if (endOpen) await endVisits(ctx, id)
  await ctx.audit('floor.code_replaced', {
    entity: 'table',
    entityId: id,
    details: { name: row.name, endedVisits: endOpen },
  })
  await ctx.live('floor', { id })
  const [card] = await cards(ctx, id)
  if (!card) throw notFound('Table')
  return card
}

export interface QrTable {
  companyId: string
  branchId: string
  tableId: string
  tableName: string
  areaId: string
  areaName: string
  areaNameAr: string | null
}

function find(tx: Tx, code: string): Promise<QrTable | undefined> {
  return tx
    .selectFrom('floor.diningTable as t')
    .innerJoin('floor.area as a', 'a.id', 't.areaId')
    .select(['t.companyId', 't.branchId', 't.id as tableId', 't.name as tableName'])
    .select(['a.id as areaId', 'a.name as areaName', 'a.nameAr as areaNameAr'])
    .where('t.qrToken', '=', code)
    .where('t.archivedAt', 'is', null)
    .executeTakeFirst()
}

/**
 * Which table a scanned code belongs to, or null for a code that was replaced or whose table is gone.
 * From a public request (nobody signed in) it looks across companies by the code alone, and the caller must then
 * work as `companyId`. With a Ctx it only finds tables of that company.
 */
export async function tableByQrToken(
  from: Ctx | { services: Services },
  code: string,
): Promise<QrTable | null> {
  if (!code || code.length > 100) return null
  const found =
    from instanceof Ctx
      ? await find(from.tx, code)
      : await withSystem(from.services.db, (tx) => find(tx, code))
  return found ?? null
}
