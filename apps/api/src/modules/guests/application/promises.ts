/** The promise book. The same promise goes with the guest to every branch until somebody keeps it. */
import type { OwedPromise, PromiseEntry, PromiseInput } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { isOwed } from '../domain/promises.ts'
import { requireGuest } from './profiles.ts'

/** What is still owed to these guests, oldest first. */
export async function owedTo(ctx: Ctx, guestIds: readonly string[]): Promise<Map<string, OwedPromise[]>> {
  const owed = new Map<string, OwedPromise[]>()
  if (guestIds.length === 0) return owed
  const rows = await ctx.tx
    .selectFrom('guests.promise')
    .select(['id', 'guestId', 'what', 'validUntil', 'state'])
    .where('guestId', 'in', [...guestIds])
    .where('state', '=', 'open')
    .orderBy('madeAt')
    .orderBy('id')
    .execute()
  const today = localDate(ctx.now)
  for (const { guestId, state, ...promise } of rows) {
    if (!isOwed({ state, validUntil: promise.validUntil }, today)) continue
    owed.set(guestId, [...(owed.get(guestId) ?? []), promise])
  }
  return owed
}

export async function makePromise(
  ctx: Ctx,
  input: PromiseInput & { feedbackId?: string | undefined },
): Promise<{ id: string }> {
  const guest = await requireGuest(ctx, input.guestId)
  const today = localDate(ctx.now)
  if (input.validUntil && input.validUntil < today) {
    throw invalid('promise_day_past', 'Choose a day that has not passed')
  }
  const id = ctx.newId()
  await ctx.tx
    .insertInto('guests.promise')
    .values({
      id,
      companyId: ctx.companyId,
      guestId: guest.id,
      what: input.what,
      madeAt: ctx.now.toISOString(),
      madeBy: ctx.actor.name,
      madeAtBranchId: ctx.branch,
      validUntil: input.validUntil ?? null,
      feedbackId: input.feedbackId ?? null,
    })
    .execute()
  await ctx.audit('guests.promise_made', {
    entity: 'guest',
    entityId: guest.id,
    details: { what: input.what },
  })
  await ctx.live('guests', { id: guest.id, branchId: null })
  return { id }
}

/** One of the two ends of a promise. Whoever comes second is told it is done already. */
async function close(
  ctx: Ctx,
  id: string,
  state: 'kept' | 'withdrawn',
  reason: string | null,
): Promise<void> {
  const row = await ctx.tx
    .selectFrom('guests.promise')
    .select(['guestId', 'what', 'state', 'validUntil'])
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Promise')
  if (row.state !== 'open') throw conflict('promise_closed', 'This promise was already kept or withdrawn')
  await ctx.tx
    .updateTable('guests.promise')
    .set({
      state,
      closedAt: ctx.now.toISOString(),
      closedBy: ctx.actor.name,
      closedAtBranchId: ctx.branch,
      closedReason: reason,
    })
    .where('id', '=', id)
    .execute()
  await ctx.audit(state === 'kept' ? 'guests.promise_kept' : 'guests.promise_withdrawn', {
    entity: 'guest',
    entityId: row.guestId,
    details: { what: row.what, ...(reason ? { reason } : {}) },
  })
  await ctx.live('guests', { id: row.guestId, branchId: null })
}

export const keepPromise = (ctx: Ctx, id: string) => close(ctx, id, 'kept', null)
export const withdrawPromise = (ctx: Ctx, id: string, reason: string) => close(ctx, id, 'withdrawn', reason)

export async function listPromises(
  ctx: Ctx,
  input: { show: 'open' | 'closed'; guestId?: string | undefined },
): Promise<PromiseEntry[]> {
  const today = localDate(ctx.now)
  let query = ctx.tx
    .selectFrom('guests.promise as p')
    .innerJoin('guests.guest as g', 'g.id', 'p.guestId')
    .select([
      'p.id',
      'p.guestId',
      'g.name as guestName',
      'p.what',
      'p.madeAt',
      'p.madeBy',
      'p.madeAtBranchId',
      'p.validUntil',
      'p.state',
      'p.closedAt',
      'p.closedBy',
      'p.closedAtBranchId',
      'p.closedReason',
    ])
    .orderBy('p.madeAt', 'desc')
    .orderBy('p.id', 'desc')
    .limit(300)
  query =
    input.show === 'open'
      ? query
          .where('p.state', '=', 'open')
          .where((eb) => eb.or([eb('p.validUntil', 'is', null), eb('p.validUntil', '>=', today)]))
      : query.where((eb) => eb.or([eb('p.state', '!=', 'open'), eb('p.validUntil', '<', today)]))
  if (input.guestId) query = query.where('p.guestId', '=', input.guestId)
  return (await query.execute()).map(({ state, ...row }) => ({
    ...row,
    state:
      state === 'open' && !isOwed({ state, validUntil: row.validUntil }, today)
        ? 'ran_out'
        : (state as PromiseEntry['state']),
  }))
}
