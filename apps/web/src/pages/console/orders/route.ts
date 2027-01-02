import { Receipt } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'orders',
  permission: 'ordering.view_history',
  nav: { group: 'sell', label: 'ordering:history.title', icon: Receipt, order: 30 },
  page: () => import('./page.tsx'),
})
