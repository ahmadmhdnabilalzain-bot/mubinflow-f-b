import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'menu/items/import',
  permission: 'catalog.manage_menu',
  wholeCompany: true,
  page: () => import('./page.tsx'),
})
