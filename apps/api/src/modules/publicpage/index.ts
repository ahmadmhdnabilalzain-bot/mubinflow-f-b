import type { AppModule } from '../../platform/module.ts'
import { publicPageRoutes } from './http/routes.ts'

export { frontDoor, previewPage, publishedPage } from './application/pages.ts'

/** The only file other modules may import from publicpage. */
export const publicPageModule: AppModule = { name: 'publicpage', routes: publicPageRoutes }
