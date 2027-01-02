import { Wine } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'compliance/alcohol',
  permission: 'compliance.view',
  nav: { group: 'compliance', label: 'compliance:serving.title', icon: Wine, order: 60 },
  page: () => import('./page.tsx'),
})
