import type { AppModule } from '../../platform/module.ts'
import { setupRoutes } from './http/routes.ts'

/** The only file other modules may import from setup. Nothing of it is for others. */
export const setupModule: AppModule = { name: 'setup', routes: setupRoutes }
