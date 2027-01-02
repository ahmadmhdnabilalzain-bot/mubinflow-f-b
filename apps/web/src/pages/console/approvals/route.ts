import { BadgeCheck } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'approvals',
  nav: { group: 'team', label: 'identity:approvals.title', icon: BadgeCheck, order: 5 },
  page: () => import('./page.tsx'),
})
