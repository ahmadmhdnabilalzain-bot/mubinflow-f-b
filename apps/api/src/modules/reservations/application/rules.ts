import { BookingRules } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { runsThisBranch } from '../../../platform/responsibility.ts'
import { prepareShortfall } from '../../nightlife/index.ts'

export async function loadRules(ctx: Ctx): Promise<BookingRules> {
  const row = await ctx.tx
    .selectFrom('reservations.rules')
    .select('rules')
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  return BookingRules.parse(row?.rules ?? {})
}

const bookingUrl = (ctx: Ctx) => `${ctx.services.guestUrl()}/book/${ctx.branch}`

export async function getRules(ctx: Ctx) {
  return { rules: await loadRules(ctx), bookingUrl: bookingUrl(ctx) }
}

export async function saveRules(ctx: Ctx, rules: BookingRules) {
  if (rules.spend.some((r) => r.minSpendFils > 0) && (await runsThisBranch(ctx))) await prepareShortfall(ctx)
  await ctx.tx
    .insertInto('reservations.rules')
    .values({ id: ctx.newId(), companyId: ctx.companyId, branchId: ctx.branch, rules: json(rules) })
    .onConflict((c) => c.columns(['companyId', 'branchId']).doUpdateSet({ rules: json(rules) }))
    .execute()
  await ctx.audit('reservations.rules_saved', { entity: 'branch', entityId: ctx.branch })
  await ctx.live('reservations')
  return { ok: true as const }
}
