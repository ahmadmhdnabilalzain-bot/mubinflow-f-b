import { ArrowLeftRight } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/take-over',
  permission: 'ordering.take_orders',
  nav: { group: 'sell', label: 'ordering:takeOver.title', icon: ArrowLeftRight, order: 91 },
  page: () => import('./page.tsx'),
})
