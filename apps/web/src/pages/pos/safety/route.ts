import { ClipboardCheck } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'safety',
  permission: 'compliance.record',
  nav: { group: 'compliance', label: 'compliance:checks.title', icon: ClipboardCheck, order: 15 },
  page: () => import('./page.tsx'),
})
