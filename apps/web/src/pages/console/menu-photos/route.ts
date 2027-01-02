import { defineRoute } from '@/shared/lib/route'

/** Opened from the item list. */
export default defineRoute({
  area: 'console',
  path: 'menu/photos',
  permission: 'catalog.manage_menu',
  page: () => import('./page.tsx'),
})
