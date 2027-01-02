import type { Uptime } from '@mubinflow/contracts'
import { sql } from 'kysely'
import { withSystem } from '../../../platform/db.ts'
import type { Services } from '../../../platform/services.ts'
import { minuteOf, uptimeOf } from '../domain/uptime.ts'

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

/** Over the last 30 days, or since the server was first watched. */
export async function uptime(services: Services): Promise<Uptime> {
  const now = services.clock.now()
  const from = new Date(now.getTime() - 30 * 86_400_000)
  const { rows } = await withSystem(services.db, (tx) =>
    sql<{ first: Date | null; seen: number }>`
      select min(minute) as first, count(*)::int as seen from upkeep.beat
      where minute >= ${from} and minute < ${minuteOf(now)}`.execute(tx),
  )
  const { first = null, seen = 0 } = rows[0] ?? {}
  return uptimeOf(first ? new Date(first) : null, now, seen)
}
