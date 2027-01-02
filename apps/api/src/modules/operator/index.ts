import { type AppModule, on } from '../../platform/module.ts'
import { entitlementGate } from './application/gate.ts'
import { startTrial } from './application/subscriptions.ts'
import { operatorRoutes } from './http/routes.ts'

/** The only file other modules may import from operator. */
export { createFirstOwner } from './application/staff.ts'

export const operatorModule: AppModule = {
  name: 'operator',
  routes: operatorRoutes,
  rawRoutes: (_app, services) => {
    services.entitlement = entitlementGate(services)
  },
  handlers: [on('identity.company_created', 'operator.start_trial', (ctx) => startTrial(ctx))],
}
