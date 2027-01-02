import type { AppModule } from '../../platform/module.ts'
import { listeners } from './application/listeners.ts'
import { sendDueReminders } from './application/reminders.ts'
import { reservationsRoutes } from './http/routes.ts'
import { reservationsWebhooks } from './http/webhooks.ts'

/** The only file other modules may import from reservations. All of these need a ctx with a branch. */
export { availability, book, cancel, change } from './application/booking.ts'
export { listChannels, saveChannel } from './application/channels.ts'
export { bookedParties, guestsByDay } from './application/floor.ts'
export { bookingPagePath, manageLink } from './application/public.ts'
// For the connections page: where booking sites with their own interface stand.
export { bookingSites } from './infrastructure/booking-sites.ts'

export const reservationsModule: AppModule = {
  name: 'reservations',
  routes: reservationsRoutes,
  rawRoutes: reservationsWebhooks,
  handlers: listeners,
  schedules: [{ name: 'reservations.reminders', every: { minutes: 5 }, run: sendDueReminders }],
}
