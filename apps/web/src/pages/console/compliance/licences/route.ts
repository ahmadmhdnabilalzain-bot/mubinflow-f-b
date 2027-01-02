import { ShieldCheck } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'compliance/licences',
  permission: 'compliance.view',
  nav: { group: 'compliance', label: 'compliance:licences.title', icon: ShieldCheck, order: 10 },
  page: () => import('./page.tsx'),
})
