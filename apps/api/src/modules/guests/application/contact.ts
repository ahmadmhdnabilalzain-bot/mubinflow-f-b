import type { Ctx } from '../../../platform/context.ts'
import { guestByPhone, phonesOf, resolveGuest } from './profiles.ts'

export interface GuestContact {
  id: string
  name: string
  /** The first number, in international form. */
  phone: string | null
  language: 'en' | 'ar'
}

/** How to reach one guest, or whose number this is. For modules that write to guests; no health data. */
export async function guestContact(
  ctx: Ctx,
  by: { id: string } | { phone: string },
): Promise<GuestContact | null> {
  const id = 'id' in by ? by.id : await guestByPhone(ctx, by.phone)
  const guest = id ? await resolveGuest(ctx, id) : null
  if (!guest) return null
  const phones = (await phonesOf(ctx, [guest.id])).get(guest.id) ?? []
  return {
    id: guest.id,
    name: guest.name,
    phone: phones[0] ?? null,
    language: guest.language as 'en' | 'ar',
  }
}

/** Whether this number belongs to somebody who has been here and paid before. */
export async function servedBefore(ctx: Ctx, phone: string): Promise<boolean> {
  const id = await guestByPhone(ctx, phone)
  const guest = id ? await resolveGuest(ctx, id) : null
  if (!guest) return false
  const habit = await ctx.tx
    .selectFrom('guests.habit')
    .select('visits')
    .where('guestId', '=', guest.id)
    .executeTakeFirst()
  return (habit?.visits ?? 0) > 0
}
