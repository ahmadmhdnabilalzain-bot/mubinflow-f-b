import { BookingRules } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'

export async function loadRules(ctx: Ctx): Promise<BookingRules> {
  const row = await ctx.tx
    .selectFrom('reservations.rules')
    .select('rules')
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  return BookingRules.parse(row?.rules ?? {})
}

const bookingUrl = (ctx: Ctx) => `${ctx.services.config.publicUrl}/book/${ctx.branch}`

export async function getRules(ctx: Ctx) {
  return { rules: await loadRules(ctx), bookingUrl: bookingUrl(ctx) }
}

export async function saveRules(ctx: Ctx, rules: BookingRules) {
  await ctx.tx
    .insertInto('reservations.rules')
    .values({ id: ctx.newId(), companyId: ctx.companyId, branchId: ctx.branch, rules: json(rules) })
    .onConflict((c) => c.columns(['companyId', 'branchId']).doUpdateSet({ rules: json(rules) }))
    .execute()
  await ctx.audit('reservations.rules_saved', { entity: 'branch', entityId: ctx.branch })
  await ctx.live('reservations')
  return { ok: true as const }
}
