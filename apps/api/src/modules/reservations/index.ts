import type { AppModule } from '../../platform/module.ts'
import { listeners } from './application/listeners.ts'
import { sendDueReminders } from './application/reminders.ts'
import { forgetOldBookings } from './application/retention.ts'
import { reservationsRoutes } from './http/routes.ts'
import { reservationsWebhooks } from './http/webhooks.ts'

/** The only file other modules may import from reservations. All of these need a ctx with a branch. */
export { availability, book, cancel, change } from './application/booking.ts'
export { bookedParties, guestsByDay } from './application/floor.ts'
export { bookingPagePath, manageLink } from './application/public.ts'

export const reservationsModule: AppModule = {
  name: 'reservations',
  routes: reservationsRoutes,
  rawRoutes: reservationsWebhooks,
  handlers: listeners,
  schedules: [
    { name: 'reservations.reminders', every: { minutes: 5 }, run: sendDueReminders },
    { name: 'reservations.retention', every: { day: '03:30' }, each: 'branch', run: forgetOldBookings },
  ],
}
