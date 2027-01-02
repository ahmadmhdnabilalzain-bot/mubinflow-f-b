import { ClipboardList } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'compliance/inspection',
  permission: 'compliance.view',
  nav: { group: 'compliance', label: 'compliance:inspection.title', icon: ClipboardList, order: 50 },
  page: () => import('./page.tsx'),
})
