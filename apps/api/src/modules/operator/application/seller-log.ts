import { newId } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { json, withSystem } from '../../../platform/db.ts'

/** The seller's own record of what its people did in a customer's account. Kept where the seller is: in the cloud. */
export async function noteInSellerLog(
  ctx: Ctx,
  who: { staffId: string | null; staffName: string },
  action: string,
  details: Record<string, unknown>,
): Promise<void> {
  if (ctx.services.config.nodeKind !== 'cloud') return
  // The log is outside every company's reach, so it is written apart from the company's own transaction.
  await withSystem(ctx.services.side, (tx) =>
    tx
      .insertInto('operator.log')
      .values({
        id: newId(ctx.now.getTime()),
        at: ctx.now.toISOString(),
        staffId: who.staffId,
        staffName: who.staffName,
        action,
        aboutCompanyId: ctx.companyId,
        details: json(details),
      })
      .execute(),
  )
}
