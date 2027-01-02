import { Store } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'menu/branch',
  permission: 'catalog.manage_prices',
  nav: { group: 'menu', label: 'catalog:nav.branch', icon: Store, order: 41 },
  page: () => import('./page.tsx'),
})
