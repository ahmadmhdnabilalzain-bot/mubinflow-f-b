import { Percent } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'settings/charges',
  permission: 'tax.view',
  nav: { group: 'settings', label: 'tax:charges.title', icon: Percent, order: 40 },
  page: () => import('./page.tsx'),
})
