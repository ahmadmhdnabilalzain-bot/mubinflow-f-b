import type { AppModule } from '../../platform/module.ts'
import { describeDeposits, referToDeposits } from '../payments/index.ts'
import { describeReservationsApprovals } from './application/approval-subjects.ts'
import { bookingsOfOrder, depositSubjects, letUnpaidGo } from './application/expiry.ts'
import { listeners } from './application/listeners.ts'
import { sendDueReminders } from './application/reminders.ts'
import { lapseRequests } from './application/requests.ts'
import { forgetOldBookings } from './application/retention.ts'
import { reservationsRoutes } from './http/routes.ts'
import { reservationsWebhooks } from './http/webhooks.ts'

/**
 * How bookings join the running system. Apart from index.ts, so that using a function of bookings starts nothing.
 */
// What was paid when booking is offered first on that party's bill.
referToDeposits('reservations.bookings', bookingsOfOrder)
describeDeposits('reservations.bookings', depositSubjects)

describeReservationsApprovals()

export const reservationsModule: AppModule = {
  name: 'reservations',
  routes: reservationsRoutes,
  rawRoutes: reservationsWebhooks,
  handlers: listeners,
  schedules: [
    { name: 'reservations.reminders', every: { minutes: 5 }, run: sendDueReminders },
    { name: 'reservations.retention', every: { day: '03:30' }, each: 'branch', run: forgetOldBookings },
    // Online money arrives in the cloud, so only there is it certain that nothing was paid.
    { name: 'reservations.unpaid', every: { minutes: 1 }, run: letUnpaidGo },
    // Made in the cloud, and given up there: the venue's server cannot be reached to do it.
    { name: 'reservations.requests', every: { minutes: 1 }, run: lapseRequests },
  ],
}
