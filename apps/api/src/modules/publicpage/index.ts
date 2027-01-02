import type { AppModule } from '../../platform/module.ts'
import { pageHtmlRoutes } from './http/page-html.ts'
import { publicPageRoutes } from './http/routes.ts'
import { sitemapRoutes } from './http/sitemap.ts'

export { frontDoor, publishedPage } from './application/pages.ts'
export { venueStructuredData } from './application/search.ts'
export { pageAddress, type SearchLang } from './domain/address.ts'

/** The only file other modules may import from publicpage. */
export const publicPageModule: AppModule = {
  name: 'publicpage',
  routes: publicPageRoutes,
  siteRoutes: (app, services) => {
    sitemapRoutes(app, services)
    pageHtmlRoutes(app, services)
  },
}
