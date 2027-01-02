import { Footprints } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'compliance/walk',
  permission: 'compliance.record',
  nav: { group: 'compliance', label: 'compliance:walk.title', icon: Footprints, order: 15 },
  page: () => import('./page.tsx'),
})
