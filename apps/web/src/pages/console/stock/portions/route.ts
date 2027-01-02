import { Scale } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'stock/portions',
  permission: 'stock.view_cost',
  nav: { group: 'stock', label: 'stock:portions.title', icon: Scale, order: 47 },
  page: () => import('./page.tsx'),
})
