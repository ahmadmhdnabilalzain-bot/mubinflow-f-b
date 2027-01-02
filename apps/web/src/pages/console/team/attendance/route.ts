import { Clock } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'team/attendance',
  permission: 'people.manage_attendance',
  nav: { group: 'team', label: 'people:nav.attendance', icon: Clock, order: 30 },
  page: () => import('./page.tsx'),
})
