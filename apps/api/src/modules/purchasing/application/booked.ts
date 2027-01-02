/**
 * The dishes booked for coming days, told to purchasing by whoever books them: purchasing plans for them without
 * depending on that module.
 */
import type { Ctx } from '../../../platform/context.ts'

export type BookedDishes = (
  ctx: Ctx,
  from: string,
  to: string,
) => Promise<{ day: string; menuItemId: string; qty: number }[]>

let source: BookedDishes = async () => []

export function setBookedDishes(dishes: BookedDishes): void {
  source = dishes
}

export const bookedDishes: BookedDishes = (ctx, from, to) => source(ctx, from, to)
