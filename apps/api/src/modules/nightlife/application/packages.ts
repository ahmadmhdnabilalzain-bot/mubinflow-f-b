import type { PackageInput } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { addLines, orderView } from '../../ordering/index.ts'
import { startRun } from './bottle-runs.ts'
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
  // Somebody has to carry it out: the floor is told where, and what.
  const view = await orderView(ctx, orderId)
  const sold = view.lines.findLast((l) => l.menuItemId === input.menuItemId)
  if (sold) await startRun(ctx, orderId, sold)
  await ctx.notify({
    kind: 'nightlife.bottle',
    permission: 'nightlife.floor',
    params: {
      name: view.tableNames.join(', ') || view.customerName || `#${view.number}`,
      item: sold?.name ?? '',
    },
    link: `/pos/order/${orderId}`,
    dedupeKey: `nightlife.bottle:${sold?.id}`,
  })
  await ctx.live('nightlife')
}
