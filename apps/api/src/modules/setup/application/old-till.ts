import type { OldTillDay } from '@mubinflow/contracts'
import { addDays, businessDay } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { getBranch } from '../../identity/index.ts'
import { salesByDay } from '../../tax/index.ts'

const DAYS = 14

async function today(ctx: Ctx): Promise<string> {
  return businessDay(ctx.now, (await getBranch(ctx, ctx.branch)).closingHour)
}

/** The last two weeks, newest first: what the old till said and what was sold here. */
export async function oldTillDays(ctx: Ctx): Promise<OldTillDay[]> {
  const to = await today(ctx)
  const from = addDays(to, 1 - DAYS)
  const sold = await salesByDay(ctx, from, to)
  const typed = new Map(
    (
      await ctx.tx
        .selectFrom('setup.oldTillDay')
        .select(['businessDay', 'amountFils', 'note'])
        .where('branchId', '=', ctx.branch)
        .where('businessDay', '>=', from)
        .execute()
    ).map((r) => [r.businessDay, r]),
  )
  return Array.from({ length: DAYS }, (_, i) => {
    const day = addDays(to, -i)
    const old = typed.get(day)
    return {
      businessDay: day,
      oldFils: old?.amountFils ?? null,
      newFils: sold.get(day) ?? 0,
      note: old?.note ?? null,
    }
  })
}

export async function saveOldTill(
  ctx: Ctx,
  day: string,
  input: { amountFils: number | null; note?: string | null | undefined },
): Promise<void> {
  if (day > (await today(ctx))) throw invalid('day_in_future', 'That day has not come yet')
  await ctx.lock(`setup.old_till:${ctx.branch}:${day}`)
  if (input.amountFils === null) {
    await ctx.tx
      .deleteFrom('setup.oldTillDay')
      .where('branchId', '=', ctx.branch)
      .where('businessDay', '=', day)
      .execute()
  } else {
    const set = { amountFils: input.amountFils, note: input.note?.trim() || null }
    await ctx.tx
      .insertInto('setup.oldTillDay')
      .values({
        id: sql<string>`platform.stable_id(${ctx.companyId}::text, ${ctx.branch}::text, 'setup.old_till', ${day}::text)`,
        companyId: ctx.companyId,
        branchId: ctx.branch,
        businessDay: day,
        ...set,
      })
      .onConflict((c) => c.columns(['branchId', 'businessDay']).doUpdateSet(set))
      .execute()
  }
  await ctx.audit('setup.old_till_entered', { details: { day, amountFils: input.amountFils } })
  await ctx.live('setup')
}
