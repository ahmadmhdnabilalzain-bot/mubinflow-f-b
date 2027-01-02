import { Soup } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'kitchen-orders',
  permission: 'segments.internal_orders',
  group: true,
  nav: { group: 'stock', label: 'segments:kitchen.title', icon: Soup, order: 60 },
  page: () => import('./page.tsx'),
})
