import type { AppModule } from '../../platform/module.ts'
import { operatorRoutes } from './http/routes.ts'

/** The only file other modules may import from operator. */
export { createFirstOwner } from './application/staff.ts'

export const operatorModule: AppModule = { name: 'operator', routes: operatorRoutes }
