import { CalendarRange } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'team/rota',
  permission: 'people.plan_rota',
  nav: { group: 'team', label: 'people:nav.rota', icon: CalendarRange, order: 20 },
  page: () => import('./page.tsx'),
})
