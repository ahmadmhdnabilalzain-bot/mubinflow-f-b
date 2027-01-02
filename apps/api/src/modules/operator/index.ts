import { type AppModule, on } from '../../platform/module.ts'
import { billIfDue } from './application/billing.ts'
import { entitlementGate, newOrderGate } from './application/gate.ts'
import { closeIfDue } from './application/leaving.ts'
import { refreshLicences } from './application/licence.ts'
import { queueReminders, remindByEmail, remindByWhatsApp } from './application/reminders.ts'
import { tellUnread } from './application/rule-changes.ts'
import { startTrial } from './application/subscriptions.ts'
import { supportLog } from './application/support.ts'
import { exportRoute } from './http/export-route.ts'
import { operatorRoutes } from './http/routes.ts'

/** The only file other modules may import from operator. */
export { plannedWork, uptimeTarget } from './application/promises.ts'
export { noteInSellerLog } from './application/seller-log.ts'
export { createFirstOwner } from './application/staff.ts'

export const operatorModule: AppModule = {
  name: 'operator',
  routes: operatorRoutes,
  rawRoutes: (app, services) => {
    exportRoute(app, services)
    services.entitlement = entitlementGate(services)
    services.newOrder = newOrderGate(services)
    services.supportLog = supportLog(services)
  },
  handlers: [
    on('identity.company_created', 'operator.start_trial', (ctx) => startTrial(ctx)),
    // Apart, so that a failure of one way is tried again without repeating the other.
    on('operator.reminder_due', 'operator.remind_by_email', remindByEmail),
    on('operator.reminder_due', 'operator.remind_by_whatsapp', remindByWhatsApp),
  ],
  schedules: [
    { name: 'operator.rules', every: { day: '08:30' }, each: 'company', run: tellUnread },
    {
      name: 'operator.reminders',
      // After the invoices of the day, when people are at work.
      every: { day: '09:00' },
      each: 'company',
      run: queueReminders,
    },
    {
      name: 'operator.licences',
      every: { hour: true },
      each: 'company',
      run: refreshLicences,
    },
    {
      name: 'operator.closing',
      // After the night's business.
      every: { day: '06:00' },
      each: 'company',
      run: closeIfDue,
    },
    {
      name: 'operator.billing',
      // After the night's business, early enough for the invoice to be read the same day.
      every: { day: '08:00' },
      each: 'company',
      run: async (ctx) => {
        await billIfDue(ctx)
      },
    },
  ],
}
