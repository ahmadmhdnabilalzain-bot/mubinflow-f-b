import { ChartColumn } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'reports/reservations',
  permission: 'reservations.view_report',
  nav: { group: 'reports', label: 'reservations:report.title', icon: ChartColumn, order: 40 },
  needsTables: true,
  page: () => import('./page.tsx'),
})
