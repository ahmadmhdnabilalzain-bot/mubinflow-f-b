import { TrendingUp } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'stock/price-shock',
  permission: 'stock.view_cost',
  nav: { group: 'stock', label: 'stock:shock.title', icon: TrendingUp, order: 46 },
  page: () => import('./page.tsx'),
})
