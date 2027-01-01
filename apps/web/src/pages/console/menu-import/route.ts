import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'menu/import',
  permission: 'catalog.manage_menu',
  page: () => import('./page.tsx'),
})
