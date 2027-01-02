import { Boxes } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'stock',
  permission: 'stock.view',
  sharedEdit: 'stock.manage',
  nav: { group: 'stock', label: 'stock:title', icon: Boxes, order: 10 },
  page: () => import('./page.tsx'),
})
