import type { AppModule } from '../../platform/module.ts'
import { guestAccountRoutes } from './http/routes.ts'

/** The only file other modules may import from guestaccount. */
export const guestAccountModule: AppModule = { name: 'guestaccount', routes: guestAccountRoutes }
