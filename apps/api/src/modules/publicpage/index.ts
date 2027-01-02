import type { AppModule } from '../../platform/module.ts'
import { publicPageRoutes } from './http/routes.ts'

/** The only file other modules may import from publicpage. */
export const publicPageModule: AppModule = { name: 'publicpage', routes: publicPageRoutes }
