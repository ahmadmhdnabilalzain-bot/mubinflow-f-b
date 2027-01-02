import { LayoutGrid } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos',
  permission: 'ordering.take_orders',
  nav: { group: 'sell', label: 'ordering:nav.tables', icon: LayoutGrid, order: 10, pinned: true },
  needsTables: true,
  elsewhere: '/pos/counter',
  page: () => import('./page.tsx'),
})
