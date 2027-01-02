import type { Ctx } from '../../../platform/context.ts'

export interface EventDish {
  day: string
  menuItemId: string
  /** Milli portions. */
  qty: number
}

/** The dishes of the catering events this branch has agreed to cook, for whoever plans the kitchen. */
export async function eventDishes(ctx: Ctx, from: string, to: string): Promise<EventDish[]> {
  const rows = await ctx.tx
    .selectFrom('segments.event as e')
    .innerJoin('segments.quote as q', (join) =>
      join.onRef('q.eventId', '=', 'e.id').onRef('q.version', '=', 'e.acceptedVersion'),
    )
    .select(['e.day', 'q.lines'])
    .where('e.branchId', '=', ctx.branch)
    .where('e.day', '>=', from)
    .where('e.day', '<=', to)
    .where('e.status', 'in', ['accepted', 'done'])
    .execute()
  return rows.flatMap((row) =>
    (row.lines as unknown as { menuItemId: string | null; qty: number }[]).flatMap((line) =>
      line.menuItemId ? [{ day: row.day, menuItemId: line.menuItemId, qty: line.qty * 1_000 }] : [],
    ),
  )
}

/** What the clients agreed to pay for the events of each day. */
export async function eventValues(
  ctx: Ctx,
  from: string,
  to: string,
): Promise<{ day: string; totalFils: number }[]> {
  return ctx.tx
    .selectFrom('segments.event as e')
    .innerJoin('segments.quote as q', (join) =>
      join.onRef('q.eventId', '=', 'e.id').onRef('q.version', '=', 'e.acceptedVersion'),
    )
    .select(['e.day', 'q.totalFils'])
    .where('e.branchId', '=', ctx.branch)
    .where('e.day', '>=', from)
    .where('e.day', '<=', to)
    .where('e.status', 'in', ['accepted', 'done'])
    .execute()
}
