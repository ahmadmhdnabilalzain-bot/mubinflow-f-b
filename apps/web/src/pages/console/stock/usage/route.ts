import { Scale } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'stock/usage',
  permission: 'stock.view_cost',
  nav: { group: 'reports', label: 'stock:usage.title', icon: Scale, order: 10 },
  page: () => import('./page.tsx'),
})
