import { AppTerms } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { expectedCommission } from '../domain/statement.ts'

/**
 * What the apps will take for a day's sales of these branches, by their agreed rates, as far as no statement has said
 * it yet. Once one has, the books hold the commission.
 */
export async function commissionDue(ctx: Ctx, day: string, branchIds: string[]): Promise<number> {
  const { rows } = await sql<{ terms: unknown; total: number; discount: number }>`
    select a.terms, o.total_fils as total, o.discount_fils as discount from channels.app_order o
    join channels.app a on a.id = o.app_id
    where o.business_day = ${day} and o.branch_id = any(${branchIds}::uuid[]) and o.invoice_id is not null
      and o.state in ('accepted', 'ready', 'handed_over')
      and not exists (select 1 from channels.statement_line l where l.app_order_id = o.id)`.execute(ctx.tx)
  return rows.reduce(
    (sum, r) =>
      sum + expectedCommission(AppTerms.parse(r.terms), { totalFils: r.total, discountFils: r.discount }),
    0,
  )
}
