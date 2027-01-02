import { ContactRound } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'team/staff',
  permission: 'people.view_staff',
  nav: { group: 'team', label: 'people:nav.staff', icon: ContactRound, order: 10 },
  page: () => import('./page.tsx'),
})
