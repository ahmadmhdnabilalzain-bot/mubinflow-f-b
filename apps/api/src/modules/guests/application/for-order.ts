import type { OrderGuest } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { jsonArrayFrom } from 'kysely/helpers/postgres'
import type { Ctx } from '../../../platform/context.ts'
import { readAllergies } from '../infrastructure/health.ts'
import { openChildren } from './family.ts'
import { resolveGuest } from './profiles.ts'

/** What the floor and the kitchen need to know about a guest. Null when the profile no longer exists. */
export async function guestForOrder(ctx: Ctx, guestId: string): Promise<OrderGuest | null> {
  const guest = await resolveGuest(ctx, guestId)
  if (!guest) return null
  // Asked for with every order, so the visits and what is owed come in one statement.
  const today = localDate(ctx.now)
  const more = await ctx.tx
    .selectNoFrom((eb) => [
      eb.selectFrom('guests.habit').select('visits').where('guestId', '=', guest.id).as('visits'),
      jsonArrayFrom(
        eb
          .selectFrom('guests.promise')
          .select(['id', 'what', 'validUntil'])
          .where('guestId', '=', guest.id)
          .where('state', '=', 'open')
          .where((w) => w.or([w('validUntil', 'is', null), w('validUntil', '>=', today)]))
          .orderBy('madeAt')
          .orderBy('id'),
      ).as('promises'),
      jsonArrayFrom(
        eb.selectFrom('guests.child').select(['id', 'sealed']).where('guestId', '=', guest.id),
      ).as('children'),
    ])
    .executeTakeFirstOrThrow()
  return {
    id: guest.id,
    name: guest.name,
    regularNumber: String(guest.regularNumber),
    vip: guest.vip,
    tags: guest.tags,
    visits: more.visits ?? 0,
    promises: more.promises,
    children: await openChildren(ctx, more.children, true),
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
