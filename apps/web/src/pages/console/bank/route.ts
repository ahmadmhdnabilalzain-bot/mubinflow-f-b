import { Banknote } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  only: 'cloud',
  path: 'money/bank',
  permission: 'ledger.manage',
  nav: { group: 'money', label: 'ledger:bank.title', icon: Banknote, order: 45 },
  page: () => import('./page.tsx'),
})
