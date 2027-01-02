import { TrendingUp } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'team/performance',
  permission: 'people.view_labour_cost',
  nav: { group: 'team', label: 'people:nav.performance', icon: TrendingUp, order: 60 },
  page: () => import('./page.tsx'),
})
