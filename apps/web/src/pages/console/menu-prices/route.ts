import { Tags } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'menu/prices',
  permission: 'catalog.view_menu',
  nav: { group: 'menu', label: 'catalog:nav.prices', icon: Tags, order: 40 },
  page: () => import('./page.tsx'),
})
