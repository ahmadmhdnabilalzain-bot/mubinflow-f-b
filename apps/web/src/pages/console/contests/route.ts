import { Trophy } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'contests',
  permission: 'insights.manage_contests',
  nav: { group: 'team', label: 'insights:nav.contests', icon: Trophy, order: 45 },
  page: () => import('./page.tsx'),
})
