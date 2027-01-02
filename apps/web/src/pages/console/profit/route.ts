import { TrendingUp } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'money/profit',
  permission: 'ledger.view',
  nav: { group: 'money', label: 'ledger:profit.title', icon: TrendingUp, order: 10 },
  page: () => import('./page.tsx'),
})
