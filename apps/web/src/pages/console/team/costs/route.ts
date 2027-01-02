import { CalendarClock } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  only: 'cloud',
  path: 'team/costs',
  permission: 'people.view_pay',
  nav: { group: 'team', label: 'people:nav.costs', icon: CalendarClock, order: 55 },
  page: () => import('./page.tsx'),
})
