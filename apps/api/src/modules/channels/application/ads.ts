import type { AdSpend, AdSpendInput } from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, notFound } from '../../../platform/errors.ts'

export async function adSpend(ctx: Ctx, query: { from: string; to: string }): Promise<AdSpend[]> {
  const rows = await ctx.tx
    .selectFrom('channels.adSpend as s')
    .innerJoin('channels.app as a', 'a.id', 's.appId')
    .leftJoin('channels.adSpend as back', 'back.reverses', 's.id')
    .select([
      's.id',
      's.appId',
      'a.name as appName',
      's.day',
      's.amountFils',
      's.note',
      's.reverses',
      'back.id as backId',
    ])
    .where('s.branchId', '=', ctx.branch)
    .where('s.day', '>=', query.from)
    .where('s.day', '<=', query.to)
    .orderBy('s.day', 'desc')
    .orderBy('s.at', 'desc')
    .execute()
  return rows.map(({ reverses, backId, ...row }) => ({
    ...row,
    settled: reverses !== null || backId !== null,
  }))
}

export async function addAdSpend(ctx: Ctx, id: string, input: z.output<typeof AdSpendInput>): Promise<void> {
  const app = await ctx.tx
    .selectFrom('channels.app')
    .select(['branchId', 'name'])
    .where('id', '=', input.appId)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!app) throw notFound('Delivery app')
  // The id comes from the screen, so that a second press is not paid for twice.
  const added = await ctx.tx
    .insertInto('channels.adSpend')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: app.branchId,
      appId: input.appId,
      day: input.day,
      amountFils: input.amountFils,
      note: input.note,
      enteredBy: ctx.actor.name,
      at: ctx.now.toISOString(),
    })
    .onConflict((c) => c.column('id').doNothing())
    .returning('id')
    .executeTakeFirst()
  if (!added) return
  await ctx.audit('channels.ad_spend_added', {
    entity: 'delivery_app',
    entityId: input.appId,
    details: { app: app.name, day: input.day, amountFils: input.amountFils },
  })
  await ctx.live('channels')
}

export async function reverseAdSpend(ctx: Ctx, id: string): Promise<void> {
  await ctx.lock(`channels.ad:${id}`)
  const entry = await ctx.tx
    .selectFrom('channels.adSpend')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!entry) throw notFound('Advertising entry')
  const back = await ctx.tx
    .selectFrom('channels.adSpend')
    .select('id')
    .where('reverses', '=', id)
    .executeTakeFirst()
  if (entry.reverses || back) throw conflict('already_reversed', 'This entry was already taken back')
  await ctx.tx
    .insertInto('channels.adSpend')
    .values({
      ...entry,
      id: ctx.newId(),
      amountFils: -entry.amountFils,
      reverses: id,
      enteredBy: ctx.actor.name,
      at: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('channels.ad_spend_reversed', {
    entity: 'delivery_app',
    entityId: entry.appId,
    details: { day: entry.day, amountFils: entry.amountFils },
  })
  await ctx.live('channels')
}
