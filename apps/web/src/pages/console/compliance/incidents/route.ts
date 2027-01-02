import { Siren } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'compliance/incidents',
  permission: 'compliance.view',
  nav: { group: 'compliance', label: 'compliance:incidents.title', icon: Siren, order: 40 },
  page: () => import('./page.tsx'),
})
