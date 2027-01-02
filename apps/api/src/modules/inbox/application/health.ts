import type { HealthCheck } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'

/** Longer than this and a message is not "on its way" any more. */
const STUCK_MS = 10 * 60_000
const DAY_MS = 86_400_000

/** What the health page says about messages to guests: ones that wait, and ones that did not get through today. */
export async function messageHealth(ctx: Ctx): Promise<HealthCheck[]> {
  const ago = (ms: number) => new Date(ctx.now.getTime() - ms).toISOString()
  const count = async (status: 'queued' | 'failed', from: string, until: string) =>
    Number(
      (
        await ctx.tx
          .selectFrom('inbox.message')
          .select((eb) => eb.fn.countAll<number>().as('count'))
          .where('direction', '=', 'out')
          .where('status', 'in', status === 'queued' ? ['queued', 'sending'] : ['failed'])
          .where('at', '>=', from)
          .where('at', '<=', until)
          .executeTakeFirstOrThrow()
      ).count,
    )
  const now = ctx.now.toISOString()
  const waiting = await count('queued', ago(7 * DAY_MS), ago(STUCK_MS))
  const failed = await count('failed', ago(DAY_MS), now)
  if (waiting > 0) return [{ key: 'messages', level: 'warn', code: 'waiting', params: { count: waiting } }]
  if (failed > 0) return [{ key: 'messages', level: 'warn', code: 'failed', params: { count: failed } }]
  return []
}
