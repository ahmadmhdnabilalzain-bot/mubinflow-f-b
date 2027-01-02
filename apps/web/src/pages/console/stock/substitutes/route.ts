import { ArrowLeftRight } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'stock/substitutes',
  permission: 'stock.view',
  nav: { group: 'stock', label: 'stock:substitutes.title', icon: ArrowLeftRight, order: 35 },
  page: () => import('./page.tsx'),
})
