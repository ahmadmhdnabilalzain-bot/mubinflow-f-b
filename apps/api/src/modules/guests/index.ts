import type { AppModule } from '../../platform/module.ts'

/** The only file other modules may import from guests. */
export { guestForOrder } from './application/for-order.ts'
export { findOrCreateGuest } from './application/profiles.ts'

export const guestsModule: AppModule = { name: 'guests' }
