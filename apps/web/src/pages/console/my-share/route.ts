import { Wallet } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  only: 'cloud',
  path: 'money/my-share',
  permission: 'ledger.partner_own',
  nav: { group: 'money', label: 'ledger:partners.mine', icon: Wallet, order: 89 },
  page: () => import('./page.tsx'),
})
