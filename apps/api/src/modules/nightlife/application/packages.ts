import type { PackageInput } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { addLines } from '../../ordering/index.ts'
import { readSettings } from './shared.ts'

/**
 * Bottle service: a set menu the owner marked. It goes on the bill as any other dish, so it counts towards a
 * minimum spend, and stock is taken for the bottle and every mixer by their own recipes.
 */
export async function sellPackage(ctx: Ctx, orderId: string, input: PackageInput): Promise<void> {
  const { packageItemIds } = await readSettings(ctx)
  if (!packageItemIds.includes(input.menuItemId)) {
    throw invalid('not_a_package', 'This is not one of your bottle packages')
  }
  await addLines(ctx, orderId, {
    lines: [
      {
        menuItemId: input.menuItemId,
        qty: 1000,
        options: [],
        choices: input.choices.map((c) => ({ ...c, options: [] })),
        seat: null,
        course: 0,
        note: null,
        confirmAllergy: false,
      },
    ],
    send: true,
    holdCourses: [],
    rush: false,
    confirmAllergy: false,
  })
  await ctx.live('nightlife')
}
