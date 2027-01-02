import { BookOpen } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'menu/menus',
  permission: 'catalog.view_menu',
  sharedEdit: 'catalog.manage_menu',
  nav: { group: 'menu', label: 'catalog:nav.menus', icon: BookOpen, order: 10 },
  page: () => import('./page.tsx'),
})
