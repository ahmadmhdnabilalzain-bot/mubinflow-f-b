import { GraduationCap } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/practice',
  permission: 'ordering.take_orders',
  nav: { group: 'sell', label: 'ordering:practice.title', icon: GraduationCap, order: 90 },
  page: () => import('./page.tsx'),
})
