import type { AppModule } from '../../platform/module.ts'
import { libraryPictureRoutes, libraryRoutes } from './http/routes.ts'

/** The only file other modules may import from library. */
export const libraryModule: AppModule = {
  name: 'library',
  routes: libraryRoutes,
  rawRoutes: libraryPictureRoutes,
}
