import type { GuestVisit } from '@mubinflow/contracts'
import { SYSTEM_ACTOR } from '../../../../platform/actor.ts'
import type { Ctx } from '../../../../platform/context.ts'
import { notFound } from '../../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../../platform/http.ts'
import { tableByQrToken } from '../../../floor/index.ts'
import { startVisit } from './visit.ts'

/** The code on a table card opens a short visit at that table. A replaced code opens nothing. */
export async function scan(ctx: PublicCtx, code: string): Promise<GuestVisit> {
  const table = await tableByQrToken(ctx, code)
  if (!table) throw notFound('Table code')
  const actor = { ...SYSTEM_ACTOR, kind: 'guest' as const, name: 'Guest' }
  return runAs(ctx.services, { companyId: table.companyId, branchId: table.branchId, actor }, (c) =>
    startVisit(
      c,
      {
        place: 'table',
        tableId: table.tableId,
        areaId: table.areaId,
        tableName: table.tableName,
        path: `/t/${code}`,
      },
      ctx,
    ),
  )
}

/** A tablet at the counter starts the next guest. Only a paired device can, so nobody orders "at the kiosk" from home. */
export function kioskStart(ctx: Ctx, http: Parameters<typeof startVisit>[2]): Promise<GuestVisit> {
  return startVisit(
    ctx,
    {
      place: 'kiosk',
      tableId: null,
      areaId: null,
      tableName: null,
      path: '/kiosk',
      ...(ctx.actor.deviceId ? { deviceId: ctx.actor.deviceId } : {}),
    },
    http,
  )
}
