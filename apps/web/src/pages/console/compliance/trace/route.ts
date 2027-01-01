import { Route } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'compliance/trace',
  permission: 'compliance.view',
  nav: { group: 'compliance', label: 'compliance:trace.title', icon: Route, order: 30 },
  page: () => import('./page.tsx'),
})
