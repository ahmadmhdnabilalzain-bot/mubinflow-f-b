import { ListChecks } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'menu/options',
  permission: 'catalog.view_menu',
  sharedEdit: 'catalog.manage_menu',
  nav: { group: 'menu', label: 'catalog:nav.options', icon: ListChecks, order: 30 },
  page: () => import('./page.tsx'),
})
