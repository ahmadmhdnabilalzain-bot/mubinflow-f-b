import type { OrderGuest } from '@mubinflow/contracts'
import type { Ctx } from '../../platform/context.ts'
import type { AppModule } from '../../platform/module.ts'

/** What the floor and the kitchen need to know about a guest. Null when the profile no longer exists. */
export async function guestForOrder(_ctx: Ctx, _guestId: string): Promise<OrderGuest | null> {
  return null
}

export const guestsModule: AppModule = { name: 'guests' }
