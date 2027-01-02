import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'menu/menus/:id',
  permission: 'catalog.view_menu',
  sharedEdit: 'catalog.manage_menu',
  page: () => import('./page.tsx'),
})
