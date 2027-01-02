import { ChartScatter } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'stock/menu-engineering',
  permission: 'stock.view_cost',
  nav: { group: 'reports', label: 'stock:engineering.title', icon: ChartScatter, order: 20 },
  page: () => import('./page.tsx'),
})
