import type { VenueType } from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { getBranch } from '../../identity/index.ts'

/** A pack only works in the kinds of venue it is made for. Others do not see it, and the server refuses it. */
export async function requireVenue(ctx: Ctx, types: readonly VenueType[]) {
  const branch = await getBranch(ctx, ctx.branch)
  if (!branch.venueTypes.some((t) => types.includes(t))) {
    throw invalid('pack_off', 'This is not switched on for this kind of venue')
  }
  return branch
}

/** The trading day of now in the branch being worked in. */
export async function tradingDay(ctx: Ctx): Promise<string> {
  const branch = await getBranch(ctx, ctx.branch)
  return businessDay(ctx.now, branch.closingHour)
}

export const HOTEL = ['hotel_outlet', 'beach_club'] as const
export const CATERING = ['catering'] as const
export const BUFFET = ['restaurant', 'hotel_outlet'] as const
export const BAKERY = ['bakery'] as const
export const CAFE = ['cafe'] as const
export const CLOUD_KITCHEN = ['cloud_kitchen'] as const
export const CANTEEN = ['canteen'] as const
export const POPUP = ['food_truck', 'catering'] as const
