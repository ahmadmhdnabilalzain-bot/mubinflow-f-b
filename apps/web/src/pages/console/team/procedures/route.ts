import { ScrollText } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'team/procedures',
  permission: 'people.manage_tasks',
  wholeCompany: true,
  nav: { group: 'team', label: 'people:procedures.title', icon: ScrollText, order: 95 },
  page: () => import('./page.tsx'),
})
