import type { Ctx } from '../../../platform/context.ts'

export interface GuestDetails {
  name: string
  phone: string
  language: 'en' | 'ar'
  source: string
}

/**
 * The one place reservations meets guest profiles. Until the guests module exports findOrCreateGuest, the name and
 * phone stay on the reservation only. Then this becomes:
 *   return (await findOrCreateGuest(ctx, details)).id
 */
export async function linkGuest(_ctx: Ctx, _details: GuestDetails): Promise<string | null> {
  return null
}
