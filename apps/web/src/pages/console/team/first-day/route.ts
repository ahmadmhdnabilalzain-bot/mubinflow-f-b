import { Sprout } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'team/first-day',
  permission: 'people.manage_tasks',
  nav: { group: 'team', label: 'people:nav.firstDay', icon: Sprout, order: 74 },
  page: () => import('./page.tsx'),
})
