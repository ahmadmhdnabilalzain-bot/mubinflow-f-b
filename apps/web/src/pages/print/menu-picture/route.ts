import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/menu-picture/:id',
  permission: 'catalog.view_menu',
  page: () => import('./page.tsx'),
})
