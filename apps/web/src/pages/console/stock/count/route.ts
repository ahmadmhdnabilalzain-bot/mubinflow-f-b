import { ClipboardCheck } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'stock/count',
  permission: 'stock.count',
  nav: { group: 'stock', label: 'stock:count.title', icon: ClipboardCheck, order: 20 },
  page: () => import('./page.tsx'),
})
