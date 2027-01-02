import { ALCOHOL_SERVICE_AGE } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { getBranch } from '../../identity/index.ts'
import { underAlcoholAge } from '../../people/index.ts'

/**
 * Abu Dhabi: nobody under 21 handles alcohol, and counting, moving, wasting or receiving bottles is handling it.
 * Asked of whoever is signed in, where their staff file holds a birth date.
 */
export async function refuseUnderAge(ctx: Ctx, ingredientIds: readonly string[]): Promise<void> {
  if (ingredientIds.length === 0 || (await getBranch(ctx)).emirate !== 'AUH') return
  const drink = await ctx.tx
    .selectFrom('stock.ingredient')
    .select('name')
    .where('id', 'in', [...ingredientIds])
    .where('category', '=', 'alcohol')
    .limit(1)
    .executeTakeFirst()
  if (!drink || !(await underAlcoholAge(ctx))) return
  throw invalid(
    'alcohol_handler_age',
    `Someone aged ${ALCOHOL_SERVICE_AGE.age} or over has to handle ${drink.name}`,
    {
      name: drink.name,
      age: ALCOHOL_SERVICE_AGE.age,
    },
  )
}
