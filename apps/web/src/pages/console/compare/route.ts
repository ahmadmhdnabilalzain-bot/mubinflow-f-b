import { Scale } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  only: 'cloud',
  path: 'reports/compare',
  permission: 'insights.view',
  nav: { group: 'reports', label: 'insights:compare.title', icon: Scale, order: 80 },
  page: () => import('./page.tsx'),
})
