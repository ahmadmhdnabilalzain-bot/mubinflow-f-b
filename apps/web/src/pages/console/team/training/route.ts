import { GraduationCap } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'team/training',
  permission: 'people.view_staff',
  nav: { group: 'team', label: 'people:nav.training', icon: GraduationCap, order: 60 },
  page: () => import('./page.tsx'),
})
