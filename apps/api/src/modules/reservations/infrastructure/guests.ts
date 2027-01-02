import { normalisePhone } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { findOrCreateGuest } from '../../guests/index.ts'

export interface GuestDetails {
  name: string
  phone: string
  language: 'en' | 'ar'
  source: string
}

/**
 * The one place reservations meets guest profiles. A booking is never refused over this: without a number that can be
 * read, the name and phone stay on the reservation only.
 */
export async function linkGuest(ctx: Ctx, details: GuestDetails): Promise<string | null> {
  if (!normalisePhone(details.phone)) return null
  return (await findOrCreateGuest(ctx, details)).id
}
