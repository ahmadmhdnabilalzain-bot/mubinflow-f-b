import { BellRing } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'settings/alerts',
  permission: 'insights.manage_alerts',
  nav: { group: 'settings', label: 'insights:nav.alerts', icon: BellRing, order: 60 },
  page: () => import('./page.tsx'),
})
