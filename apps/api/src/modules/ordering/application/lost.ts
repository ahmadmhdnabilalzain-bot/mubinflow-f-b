import { extractVat } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'

/** A ticket without its own time is expected within this long, and late this long after it was expected. */
const USUAL_MINUTES = 20
const GRACE_MINUTES = 10

/**
 * Lines of this branch cancelled after the kitchen had kept them waiting: sent, not ready, and past their time. The
 * value is what they would have brought, before VAT.
 */
export async function abandonedAfterWaiting(ctx: Ctx, from: string, to: string) {
  const { rows } = await sql<{ gross: string; vat: string }>`
    select distinct on (l.id) l.gross_fils as gross, l.vat_category as vat
    from ordering.order_line l
    join ordering.guest_order o on o.id = l.order_id
    join ordering.ticket_line tl on tl.line_id = l.id
    join ordering.ticket t on t.id = tl.ticket_id
    where l.branch_id = ${ctx.branch} and o.business_day between ${from} and ${to} and l.state = 'cancelled'
      and l.cancelled_at >= coalesce(t.fired_at, t.sent_at)
        + make_interval(mins => coalesce(t.prep_minutes, ${USUAL_MINUTES}::int) + ${GRACE_MINUTES}::int)
      and (t.ready_at is null or t.ready_at > l.cancelled_at)`.execute(ctx.tx)
  return {
    lines: rows.length,
    netFils: rows.reduce(
      (sum, r) => sum + (r.vat === 'S' ? extractVat(Number(r.gross)).netFils : Number(r.gross)),
      0,
    ),
  }
}
