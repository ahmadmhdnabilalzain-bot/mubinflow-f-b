import { Gavel } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'compliance/fines',
  permission: 'compliance.view',
  nav: { group: 'compliance', label: 'compliance:fines.title', icon: Gavel, order: 55 },
  page: () => import('./page.tsx'),
})
