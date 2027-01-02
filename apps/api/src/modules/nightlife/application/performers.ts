import type { Performer, PerformerInput } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { eventRow } from './shared.ts'

/** The performers of a night. Of a passport number only the end is ever shown again. */
export async function performersOf(ctx: Ctx, eventId: string): Promise<Performer[]> {
  const rows = await ctx.tx
    .selectFrom('nightlife.performer')
    .select(['id', 'name', 'nameAr', 'nationality', 'profession', 'passportSealed'])
    .where('eventId', '=', eventId)
    .orderBy('addedAt')
    .orderBy('id')
    .execute()
  if (rows.length === 0) return []
  const passports = await ctx.unseal(rows.map((r) => r.passportSealed))
  const full = ctx.can('nightlife.manage')
  return rows.map(({ passportSealed: _, ...row }, i) => ({
    ...row,
    passportEnd: full ? (passports[i] ?? '').slice(-3) : '',
  }))
}

export async function addPerformer(ctx: Ctx, eventId: string, input: PerformerInput): Promise<void> {
  await eventRow(ctx, eventId, true)
  const { passport, ...values } = input
  await ctx.tx
    .insertInto('nightlife.performer')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      eventId,
      ...values,
      passportSealed: await ctx.seal(passport),
      addedAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('nightlife.performer_added', {
    entity: 'event',
    entityId: eventId,
    details: { name: input.name },
  })
  await ctx.live('nightlife', { id: eventId })
}

export async function removePerformer(ctx: Ctx, eventId: string, id: string): Promise<void> {
  await eventRow(ctx, eventId, true)
  const removed = await ctx.tx
    .deleteFrom('nightlife.performer')
    .where('id', '=', id)
    .where('eventId', '=', eventId)
    .returning('name')
    .executeTakeFirst()
  if (!removed) throw notFound('Performer')
  await ctx.audit('nightlife.performer_removed', {
    entity: 'event',
    entityId: eventId,
    details: { name: removed.name },
  })
  await ctx.live('nightlife', { id: eventId })
}
