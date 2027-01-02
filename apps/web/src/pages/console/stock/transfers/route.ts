import { ArrowLeftRight } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'stock/transfers',
  permission: 'stock.transfer',
  nav: { group: 'stock', label: 'stock:transfers.title', icon: ArrowLeftRight, order: 80 },
  page: () => import('./page.tsx'),
})
