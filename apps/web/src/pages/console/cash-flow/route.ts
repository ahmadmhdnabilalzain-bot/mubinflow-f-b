import { Wallet } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  only: 'cloud',
  path: 'money/cash-flow',
  permission: 'ledger.view',
  nav: { group: 'money', label: 'ledger:cash.title', icon: Wallet, order: 15 },
  page: () => import('./page.tsx'),
})
