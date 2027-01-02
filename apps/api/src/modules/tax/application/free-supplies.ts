import type { FreeSupplyInput, FreeSupplyReport } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { DEEMED_SUPPLY, vatRateOn } from '@mubinflow/uae-rules'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { deemedSupply } from '../domain/free-supply.ts'
import { ofEntities, stored, taxScope } from './scope.ts'

/** What was given away in the 12 months up to today, and whether it has become a supply to declare. */
export async function freeSupplies(ctx: Ctx, entityId?: string | null): Promise<FreeSupplyReport> {
  const scope = await taxScope(ctx, entityId)
  const to = localDate(ctx.now)
  const entries = await ctx.tx
    .selectFrom('tax.freeSupply')
    .select(['id', 'date', 'recipient', 'description', 'valueFils'])
    .where(ofEntities(ctx, 'legalEntityId', scope.ids))
    .where('date', '>', addDays(to, -365))
    .orderBy('date', 'desc')
    .orderBy('id', 'desc')
    .execute()
  return {
    entries,
    ...deemedSupply(entries, vatRateOn(to)),
    perRecipientFils: DEEMED_SUPPLY.perRecipientFils,
    perYearVatFils: DEEMED_SUPPLY.perYearVatFils,
  }
}

export async function addFreeSupply(
  ctx: Ctx,
  input: z.output<typeof FreeSupplyInput>,
): Promise<FreeSupplyReport> {
  if (input.date > localDate(ctx.now)) throw invalid('future_date', 'This date has not come yet')
  const scope = await taxScope(ctx, input.entityId)
  const id = ctx.newId()
  await ctx.tx
    .insertInto('tax.freeSupply')
    .values({
      id,
      companyId: ctx.companyId,
      legalEntityId: stored(ctx, scope.head),
      date: input.date,
      recipient: input.recipient || null,
      description: input.description,
      valueFils: input.valueFils,
      addedBy: ctx.actor.id,
    })
    .execute()
  await ctx.audit('tax.free_supply_added', {
    entity: 'free_supply',
    entityId: id,
    details: { valueFils: input.valueFils, recipient: input.recipient ?? null },
  })
  await ctx.live('tax', { branchId: null })
  return freeSupplies(ctx, input.entityId)
}
