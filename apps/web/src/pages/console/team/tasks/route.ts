import { ListChecks } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'team/tasks',
  permission: 'people.manage_tasks',
  nav: { group: 'team', label: 'people:nav.tasks', icon: ListChecks, order: 70 },
  page: () => import('./page.tsx'),
})
