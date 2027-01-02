import type { AppModule } from '../../platform/module.ts'
import { freshenPictures } from './application/pictures.ts'
import { libraryPictureRoutes, libraryRoutes } from './http/routes.ts'

/** The only file other modules may import from library. */
export { starterRecipes } from './application/starter.ts'
export const libraryModule: AppModule = {
  name: 'library',
  routes: libraryRoutes,
  rawRoutes: libraryPictureRoutes,
  // Menus are the whole company's, so this runs where company work runs and reaches venues by sync.
  schedules: [
    {
      name: 'library.fresh_pictures',
      every: { day: '04:00' },
      run: async (ctx) => void (await freshenPictures(ctx)),
    },
  ],
}
