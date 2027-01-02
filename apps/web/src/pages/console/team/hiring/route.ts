import { UserPlus } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'team/hiring',
  permission: 'people.manage_staff',
  nav: { group: 'team', label: 'people:hiring.title', icon: UserPlus, order: 96 },
  page: () => import('./page.tsx'),
})
