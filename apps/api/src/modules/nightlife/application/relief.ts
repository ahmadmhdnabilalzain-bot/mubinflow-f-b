import type { ReliefItem } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { reliefFrom } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { readSettings } from './shared.ts'

/** Empty unless the owner chose to claim. Nothing here changes a VAT return: the accountant enters the claim. */
export async function reliefList(ctx: Ctx): Promise<ReliefItem[]> {
  if (!(await readSettings(ctx)).walkOutVatRelief) return []
  const rows = await ctx.tx
    .selectFrom('nightlife.walkOutDebt')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('state', '=', 'written_off')
    .orderBy('suppliedOn')
    .execute()
  const today = localDate(ctx.now)
  return rows.map((r) => {
    const from = reliefFrom(r.suppliedOn)
    return {
      id: r.id,
      name: r.name,
      suppliedOn: r.suppliedOn,
      amountFils: r.amountFils,
      vatFils: r.vatFils,
      from,
      toldOn: r.toldOn,
      ready: r.toldOn !== null && from <= today,
    }
  })
}

export async function debtorTold(ctx: Ctx, id: string): Promise<void> {
  const row = await ctx.tx
    .updateTable('nightlife.walkOutDebt')
    .set({ toldOn: localDate(ctx.now) })
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .where('state', '=', 'written_off')
    .returning('name')
    .executeTakeFirst()
  if (!row) throw notFound('Debt')
  await ctx.audit('nightlife.debtor_told', { entity: 'debt', entityId: id })
  await ctx.live('nightlife')
}
