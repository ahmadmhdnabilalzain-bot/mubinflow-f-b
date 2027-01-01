import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'menu/items/:itemId',
  permission: 'catalog.view_menu',
  page: () => import('./page.tsx'),
})
