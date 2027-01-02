/**
 * "How was your shift?". Deliberately knows nothing about who answers: no name, no audit line, no alert, no live message
 * to a watching screen, an id that says nothing and a row stamped with its week only. One tap a day is kept by the
 * device, not by the server, which would need a name for it.
 */
import type { PulseAnswer, PulseView } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { pulseWeeks } from '../domain/pulse.ts'
import { weekStart } from '../domain/time.ts'
import { today } from './attendance.ts'

export async function answerPulse(ctx: Ctx, answer: PulseAnswer) {
  await ctx.tx
    .insertInto('people.pulse')
    .values({
      id: crypto.randomUUID(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      week: weekStart(await today(ctx)),
      answer,
    })
    .execute()
  return { ok: true as const }
}

export async function pulseView(ctx: Ctx): Promise<PulseView> {
  const rows = await ctx.tx
    .selectFrom('people.pulse')
    .select(['week', 'answer'])
    .where('branchId', '=', ctx.branch)
    .execute()
  return { weeks: pulseWeeks(weekStart(await today(ctx)), rows) }
}
