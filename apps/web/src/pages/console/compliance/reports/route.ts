import { FolderCheck } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'compliance/reports',
  permission: 'compliance.view',
  nav: { group: 'compliance', label: 'compliance:shelf.title', icon: FolderCheck, order: 5 },
  page: () => import('./page.tsx'),
})
