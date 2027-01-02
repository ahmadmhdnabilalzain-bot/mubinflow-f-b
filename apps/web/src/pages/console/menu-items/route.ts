import { UtensilsCrossed } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'menu/items',
  permission: 'catalog.view_menu',
  sharedEdit: 'catalog.manage_menu',
  nav: { group: 'menu', label: 'catalog:nav.items', icon: UtensilsCrossed, order: 20 },
  page: () => import('./page.tsx'),
})
