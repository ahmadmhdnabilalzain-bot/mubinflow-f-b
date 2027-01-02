import { Undo2 } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'returns',
  permission: 'ordering.view_history',
  nav: { group: 'reports', label: 'ordering:returns.title', icon: Undo2, order: 60 },
  page: () => import('./page.tsx'),
})
