import type { OrderGuest } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { readAllergies } from '../infrastructure/health.ts'
import { resolveGuest } from './profiles.ts'

/** What the floor and the kitchen need to know about a guest. Null when the profile no longer exists. */
export async function guestForOrder(ctx: Ctx, guestId: string): Promise<OrderGuest | null> {
  const guest = await resolveGuest(ctx, guestId)
  if (!guest) return null
  const habit = await ctx.tx
    .selectFrom('guests.habit')
    .select('visits')
    .where('guestId', '=', guest.id)
    .executeTakeFirst()
  return {
    id: guest.id,
    name: guest.name,
    regularNumber: String(guest.regularNumber),
    vip: guest.vip,
    tags: guest.tags,
    visits: habit?.visits ?? 0,
    allergies: (await readAllergies(ctx, [guest.id])).get(guest.id) ?? [],
    avoids: guest.avoids,
    note: guest.note,
    blocked: guest.blockedReason !== null,
  }
}

/** Which of these guests are on the do-not-serve list. The reason stays with the profile. */
export async function blockedGuests(ctx: Ctx, guestIds: readonly string[]): Promise<Set<string>> {
  const blocked = new Set<string>()
  for (const id of new Set(guestIds)) {
    const guest = await resolveGuest(ctx, id)
    if (guest && guest.blockedReason !== null) blocked.add(id)
  }
  return blocked
}
