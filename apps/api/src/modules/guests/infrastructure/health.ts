import type { Allergen } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { seal, unseal } from '../../../platform/crypto.ts'

export interface Allergy {
  allergen: Allergen
  note: string | null
}

/** Allergies are health data: they are encrypted before they reach the database. */
export async function readAllergies(ctx: Ctx, guestIds: string[]): Promise<Map<string, Allergy[]>> {
  if (guestIds.length === 0) return new Map()
  const rows = await ctx.tx
    .selectFrom('guests.health')
    .select(['guestId', 'sealed'])
    .where('guestId', 'in', guestIds)
    .execute()
  return new Map(
    rows.map((row) => [
      row.guestId,
      JSON.parse(unseal(row.sealed, ctx.services.config.secretKey, ctx.companyId)) as Allergy[],
    ]),
  )
}

export async function writeAllergies(ctx: Ctx, guestId: string, allergies: Allergy[]): Promise<void> {
  if (allergies.length === 0) {
    await ctx.tx.deleteFrom('guests.health').where('guestId', '=', guestId).execute()
    return
  }
  const sealed = seal(JSON.stringify(allergies), ctx.services.config.secretKey, ctx.companyId)
  await ctx.tx
    .insertInto('guests.health')
    .values({ id: ctx.newId(), companyId: ctx.companyId, guestId, sealed })
    .onConflict((c) => c.column('guestId').doUpdateSet({ sealed }))
    .execute()
}
