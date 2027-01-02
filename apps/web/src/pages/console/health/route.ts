import { HeartPulse } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'settings/health',
  permission: 'upkeep.view',
  nav: { group: 'settings', label: 'upkeep:title', icon: HeartPulse, order: 36 },
  page: () => import('./page.tsx'),
})
