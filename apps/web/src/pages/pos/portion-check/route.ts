import { Scale } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'portion-check',
  permission: 'stock.count',
  nav: { group: 'stock', label: 'stock:weigh.title', icon: Scale, order: 46 },
  page: () => import('./page.tsx'),
})
