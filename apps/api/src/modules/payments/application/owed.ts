import type { Ctx } from '../../../platform/context.ts'

/** Money somebody has to hand over, send or put back on a card. What comes off an account needs nobody. */
export const HANDED_OVER = [
  'cash',
  'card',
  'online',
  'bank_transfer',
  'gift_card',
  'store_credit',
  'pass',
] as const

export const isHandedOver = (method: string) => (HANDED_OVER as readonly string[]).includes(method)

/** What is still owed on the credit notes of the back office, by row. Rows with nothing left are not listed. */
export async function outstanding(ctx: Ctx, where: { checkId?: string; id?: string } = {}) {
  let query = ctx.tx
    .selectFrom('payments.owedRefund')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('amountFils', '>', 0)
  if (where.checkId) query = query.where('checkId', '=', where.checkId)
  if (where.id) query = query.where('id', '=', where.id)
  const rows = await query.orderBy('at').orderBy('id').execute()
  if (rows.length === 0) return []
  const ids = rows.map((r) => r.id)
  const given = await ctx.tx
    .selectFrom('payments.refund')
    .select(['requestId', 'amountFils'])
    .where('requestId', 'in', ids)
    .where('method', 'in', [...HANDED_OVER])
    .execute()
  // Money the payment company has not confirmed counts as gone until a person has looked.
  const onTheWay = await ctx.tx
    .selectFrom('payments.attempt')
    .select(['referenceId', 'amountFils'])
    .where('kind', '=', 'refund')
    .where('state', '=', 'in_doubt')
    .where('referenceId', 'in', ids)
    .execute()
  return rows
    .map((row) => {
      const gone =
        given.filter((g) => g.requestId === row.id).reduce((s, g) => s + g.amountFils, 0) +
        onTheWay.filter((g) => g.referenceId === row.id).reduce((s, g) => s + g.amountFils, 0)
      return { ...row, owedFils: row.amountFils - gone }
    })
    .filter((row) => row.owedFils > 0)
}

export const owedOnCheck = async (ctx: Ctx, checkId: string): Promise<number> =>
  (await outstanding(ctx, { checkId })).reduce((s, r) => s + r.owedFils, 0)
