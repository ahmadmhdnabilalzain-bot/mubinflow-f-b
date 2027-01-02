import type { Uptime } from '@mubinflow/contracts'
import { sql } from 'kysely'
import { withSystem } from '../../../platform/db.ts'
import type { Services } from '../../../platform/services.ts'
import { plannedWork, uptimeTarget } from '../../operator/index.ts'
import { daysOf, minuteOf, uptimeOf } from '../domain/uptime.ts'

const KEEP_DAYS = 92
const BEAT_MS = 20_000

/** Notes that the server is running. Said several times in a minute, and by several processes, it counts once. */
export async function beat(services: Services): Promise<void> {
  const now = services.clock.now()
  await withSystem(services.side, async (tx) => {
    await sql`insert into upkeep.beat (minute) values (${minuteOf(now)}) on conflict do nothing`.execute(tx)
    const oldest = new Date(now.getTime() - KEEP_DAYS * 86_400_000)
    await sql`delete from upkeep.beat where minute < ${oldest}`.execute(tx)
  })
}

export function startBeating(services: Services): () => void {
  const say = () => beat(services).catch((error) => services.log.warn(error, 'Uptime was not noted'))
  void say()
  const timer = setInterval(say, BEAT_MS)
  timer.unref()
  return () => clearInterval(timer)
}

/** Over the last 30 days, or since the server was first watched. Announced work is left out of both sides. */
export async function uptime(services: Services): Promise<Uptime> {
  const now = services.clock.now()
  const from = new Date(now.getTime() - 30 * 86_400_000)
  return withSystem(services.db, async (tx) => {
    const until = minuteOf(now)
    const beats = await sql<{ minute: Date }>`
      select minute from upkeep.beat where minute >= ${from} and minute < ${until} order by minute`.execute(
      tx,
    )
    const first = beats.rows[0] ? new Date(beats.rows[0].minute) : null
    const planned = first ? await plannedWork(tx, first, until) : []
    const within = (at: Date) => planned.some((w) => at >= w.from && at < w.to)
    const seen = beats.rows.filter((b) => !within(new Date(b.minute))).length
    const minutes = planned.reduce(
      (sum, w) => sum + Math.round((w.to.getTime() - w.from.getTime()) / 60_000),
      0,
    )
    const days = daysOf(
      first,
      now,
      beats.rows.map((b) => new Date(b.minute)),
      planned,
    )
    return { ...uptimeOf(first, now, seen, minutes), days, targetPercent: await uptimeTarget(tx) }
  })
}
