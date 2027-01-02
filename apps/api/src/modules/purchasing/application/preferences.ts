/** Whom a thing is bought from: a choice of the buyer that counts before the price. */
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { getSupplier } from './suppliers.ts'

export interface Preference {
  preferredId: string | null
  backupId: string | null
}

export async function preferences(
  ctx: Ctx,
  ingredientIds: readonly string[],
): Promise<Map<string, Preference>> {
  if (ingredientIds.length === 0) return new Map()
  const rows = await ctx.tx
    .selectFrom('purchasing.preference')
    .select(['ingredientId', 'preferredId', 'backupId'])
    .where('ingredientId', 'in', [...ingredientIds])
    .execute()
  return new Map(rows.map((r) => [r.ingredientId, r]))
}

export async function savePreference(ctx: Ctx, ingredientId: string, input: Preference) {
  if (input.preferredId && input.preferredId === input.backupId) {
    throw invalid('same_supplier_twice', 'The backup has to be another supplier')
  }
  for (const id of [input.preferredId, input.backupId]) if (id) await getSupplier(ctx, id)
  const values = { preferredId: input.preferredId, backupId: input.backupId }
  await ctx.tx
    .insertInto('purchasing.preference')
    .values({
      id: sql<string>`platform.stable_id('purchasing.preference', ${ctx.companyId}::text, ${ingredientId}::text)`,
      companyId: ctx.companyId,
      ingredientId,
      ...values,
    })
    .onConflict((c) => c.columns(['companyId', 'ingredientId']).doUpdateSet(values))
    .execute()
  await ctx.audit('purchasing.preference_saved', { entity: 'ingredient', entityId: ingredientId })
  await ctx.live('purchasing', { branchId: null })
  return { ok: true as const }
}
