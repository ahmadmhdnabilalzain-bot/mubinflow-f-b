import type { AccountClosure, BodyOf, leavingApi } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { RECORD_RETENTION } from '@mubinflow/uae-rules'
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid } from '../../../platform/errors.ts'
import { eraseAllGuests } from '../../guests/index.ts'
import { closeCompany } from '../../identity/index.ts'
import { changed, lockSubscription, today } from './subscriptions.ts'

const ok = { ok: true as const }
/** Time to take the data, and to change one's mind. */
export const NOTICE_DAYS = 7

const HOLD = 'operator.legal_hold'
const Hold = z.object({ reason: z.string().nullable() })

/** Why nothing may be erased now, if somebody said so. */
const legalHold = async (ctx: Ctx) => (await ctx.setting(HOLD, Hold, { reason: null })).reason

export async function holdRecords(ctx: Ctx, reason: string | null) {
  await ctx.saveSetting(HOLD, { reason }, null)
  await ctx.audit(reason ? 'operator.records_held' : 'operator.hold_ended', {
    details: reason ? { reason } : {},
  })
  await ctx.live('operator', { branchId: null })
  return ok
}

const find = (ctx: Ctx) => ctx.tx.selectFrom('operator.closure').selectAll().executeTakeFirst()

export async function closure(ctx: Ctx): Promise<AccountClosure> {
  const row = await find(ctx)
  return {
    closeOn: row?.closeOn ?? null,
    requestedByName: row?.requestedByName ?? null,
    earliest: addDays(today(ctx), NOTICE_DAYS),
    keptYears: RECORD_RETENTION.years,
    legalHold: await legalHold(ctx),
  }
}

export async function leave(ctx: Ctx, input: BodyOf<typeof leavingApi.leave>) {
  await lockSubscription(ctx)
  if (await find(ctx)) throw conflict('already_leaving', 'The account is already set to close')
  const earliest = addDays(today(ctx), NOTICE_DAYS)
  if (input.closeOn < earliest) {
    throw invalid('leaving_too_soon', `Choose a day at least ${NOTICE_DAYS} days ahead`, { earliest })
  }
  await ctx.tx
    .insertInto('operator.closure')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      requestedByName: ctx.actor.name,
      reason: input.reason ?? null,
      closeOn: input.closeOn,
    })
    .execute()
  // Venue servers stop opening orders on that day too, and nothing is billed from then on.
  await ctx.audit('operator.leaving', { details: { closeOn: input.closeOn } })
  await changed(ctx)
  return ok
}

export async function stay(ctx: Ctx) {
  await lockSubscription(ctx)
  const row = await find(ctx)
  if (!row || row.closedAt) throw conflict('not_leaving', 'The account is not set to close')
  await ctx.tx.deleteFrom('operator.closure').where('id', '=', row.id).execute()
  await ctx.audit('operator.staying')
  await changed(ctx)
  return ok
}

/**
 * On the day: guests are forgotten, nobody can sign in, and the company is closed. Invoices, the books, stock and pay
 * records stay, because the law wants them for years.
 */
export async function closeIfDue(ctx: Ctx): Promise<void> {
  await lockSubscription(ctx)
  const row = await find(ctx)
  if (!row || row.closedAt || row.closeOn > today(ctx)) return
  // A hold keeps the guests too: they may be what a dispute is about.
  const erased = (await legalHold(ctx)) ? 0 : await eraseAllGuests(ctx)
  await ctx.tx
    .updateTable('operator.closure')
    .set({ closedAt: ctx.now.toISOString(), erasedGuests: erased })
    .where('id', '=', row.id)
    .execute()
  await closeCompany(ctx)
}
