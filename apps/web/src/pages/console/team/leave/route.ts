import { TreePalm } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'team/leave',
  permission: 'people.approve_leave',
  nav: { group: 'team', label: 'people:nav.leave', icon: TreePalm, order: 40 },
  page: () => import('./page.tsx'),
})
