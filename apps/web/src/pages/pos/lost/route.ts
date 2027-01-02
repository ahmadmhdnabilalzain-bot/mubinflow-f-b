import { PackageSearch } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'lost',
  permission: 'ordering.take_orders',
  nav: { group: 'sell', label: 'ordering:found.title', icon: PackageSearch, order: 40 },
  page: () => import('./page.tsx'),
})
