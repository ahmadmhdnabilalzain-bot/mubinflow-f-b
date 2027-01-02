import { type AppModule, on } from '../../platform/module.ts'
import { billIfDue } from './application/billing.ts'
import { entitlementGate } from './application/gate.ts'
import { startTrial } from './application/subscriptions.ts'
import { supportLog } from './application/support.ts'
import { operatorRoutes } from './http/routes.ts'

/** The only file other modules may import from operator. */
export { createFirstOwner } from './application/staff.ts'

export const operatorModule: AppModule = {
  name: 'operator',
  routes: operatorRoutes,
  rawRoutes: (_app, services) => {
    services.entitlement = entitlementGate(services)
    services.supportLog = supportLog(services)
  },
  handlers: [on('identity.company_created', 'operator.start_trial', (ctx) => startTrial(ctx))],
  schedules: [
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
