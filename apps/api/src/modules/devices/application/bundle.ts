import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'

/** For the file support is given: the hardware and how its jobs went. No names, addresses or contents. */
export async function hardwareSection(ctx: Ctx) {
  const hardware = await sql<{ what: string; state: string; count: number }>`
    select kind || ' ' || connection as what, status as state, count(*)::int as count
    from devices.peripheral where archived_at is null group by 1, 2 order by 1, 2`.execute(ctx.tx)
  const jobs = await sql<{ what: string; state: string; count: number }>`
    select 'job ' || kind as what, state, count(*)::int as count
    from devices.job where queued_at > ${new Date(ctx.now.getTime() - 86_400_000)} group by 1, 2 order by 1, 2`.execute(
    ctx.tx,
  )
  return [...hardware.rows, ...jobs.rows]
}
