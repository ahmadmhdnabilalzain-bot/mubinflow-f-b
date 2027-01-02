import { NotebookPen } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'team/handover',
  permission: 'people.manage_tasks',
  nav: { group: 'team', label: 'people:nav.handover', icon: NotebookPen, order: 72 },
  page: () => import('./page.tsx'),
})
