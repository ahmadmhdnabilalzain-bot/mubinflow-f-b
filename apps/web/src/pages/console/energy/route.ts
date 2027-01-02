import { Zap } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'energy',
  permission: 'insights.meter',
  nav: { group: 'reports', label: 'insights:energy.title', icon: Zap, order: 45 },
  page: () => import('./page.tsx'),
})
