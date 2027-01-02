import { ChartColumn } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'reports',
  permission: 'insights.view',
  nav: { group: 'reports', label: 'insights:nav.reports', icon: ChartColumn, order: 10 },
  page: () => import('./page.tsx'),
})
