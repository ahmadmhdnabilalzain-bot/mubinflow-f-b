import { UsersRound } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  only: 'cloud',
  path: 'money/customer-accounts',
  permission: 'ledger.receivables',
  nav: { group: 'money', label: 'ledger:accounts.title', icon: UsersRound, order: 42 },
  page: () => import('./page.tsx'),
})
