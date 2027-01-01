import { Trash2 } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'stock/log',
  permission: 'stock.waste',
  nav: { group: 'stock', label: 'stock:log.title', icon: Trash2, order: 30 },
  page: () => import('./page.tsx'),
})
