import { Target } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  only: 'cloud',
  path: 'money/budget',
  permission: 'ledger.view',
  nav: { group: 'money', label: 'ledger:budget.title', icon: Target, order: 50 },
  page: () => import('./page.tsx'),
})
