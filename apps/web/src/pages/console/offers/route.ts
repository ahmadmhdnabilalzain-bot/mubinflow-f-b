import { Ticket } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'offers',
  permission: 'ordering.view_history',
  nav: { group: 'reports', label: 'ordering:offers.title', icon: Ticket, order: 60 },
  page: () => import('./page.tsx'),
})
