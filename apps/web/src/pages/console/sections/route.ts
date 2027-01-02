import { Users } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'waiter-sections',
  permission: 'floor.assign_sections',
  nav: { group: 'team', label: 'floor:sections.title', icon: Users, order: 40 },
  needsTables: true,
  page: () => import('./page.tsx'),
})
